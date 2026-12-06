/**
 * 「组句」逻辑的逐字移植：对应插件 nodes.py 的 compose_prompt_text / join_prompt_text。
 * 词库与常量全部读全局 ZH.T（plugin_tables.json），函数被调用时才取，注入顺序无关。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  // nodes.py 里 CONTROL_ONLY_FIELDS / DEPENDENCY_PLACEHOLDER_VALUES 是 frozenset，
  // 早期 dump 脚本不认 frozenset 才没导出来；现在 globals 里已有，下面两张只兜旧 dump。
  const CONTROL_ONLY_FIELDS = ["写真大类", "发色模式", "穿搭结构", "场景大类", "妆容模式"];
  const DEPENDENCY_PLACEHOLDER_VALUES = { 地域族裔分支: ["大类通用外观"] };
  const SEPARATOR_CHARS = "，；。,.;！？!?：:";

  const G = () => ZH.T.globals;
  const FT = () => ZH.T.fieldText;

  /** Python 的 str.rstrip(chars)：只去掉 chars 里的字符，不是 trim */
  function rstrip(text, chars) {
    let end = text.length;
    while (end > 0 && chars.includes(text[end - 1])) end -= 1;
    return text.slice(0, end);
  }

  function has(table, key) {
    return Object.prototype.hasOwnProperty.call(table, key);
  }

  /** Python 的 fields.get(field, default) */
  function get(fields, field, fallback) {
    const value = fields[field];
    return value === undefined ? fallback : value;
  }

  /** Python 的 fields.get(field, EMPTY_CHOICE) */
  function choice(fields, field) {
    return get(fields, field, G().EMPTY_CHOICE);
  }

  /** Python 的 DEPENDENCY_PLACEHOLDER_VALUES.get(field, ()) */
  function placeholderValues(field) {
    const table = G().DEPENDENCY_PLACEHOLDER_VALUES || DEPENDENCY_PLACEHOLDER_VALUES;
    return table[field] || [];
  }

  /** nodes.py: FIELD_TEXT[field][fields[field]] */
  function fullText(fields, field) {
    return FT()[field][fields[field]];
  }

  /** nodes.py: _brief_text */
  function briefText(fields, field) {
    const value = fields[field];
    if (field === "成像媒介") return value;
    if (field === "写真主题") return `真实摄影风格的${value}`;
    const table = G().BRIEF_FIELD_TEXT[field];
    return table && has(table, value) ? table[value] : value;
  }

  /** nodes.py: _standard_text */
  function standardText(fields, field) {
    const value = fields[field];
    const table = G().STANDARD_FIELD_TEXT[field];
    if (table && has(table, value)) return table[value];
    return FT()[field][value];
  }

  /** nodes.py: _person_identity_text */
  function identityText(fields) {
    const globals = G();
    const ageValue = choice(fields, "年龄阶段");
    const age = ageValue === globals.EMPTY_CHOICE ? "" : (globals.AGE_STAGE_TEXT[ageValue] || "");

    const category = choice(fields, "族裔大类");
    const branch = choice(fields, "地域族裔分支");
    let ethnicity = "";
    if (branch !== globals.EMPTY_CHOICE && branch !== globals.ETHNICITY_BRANCH_GENERIC) {
      ethnicity = branch;
    } else if (category !== globals.EMPTY_CHOICE) {
      ethnicity = category;
    }

    if (age && ethnicity) {
      return ethnicity.includes("外观")
        ? `一位${age}、具有${ethnicity}的成年女性`
        : `一位${age}的${ethnicity}成年女性`;
    }
    if (age) return `一位${age}的成年女性`;
    if (ethnicity) {
      return ethnicity.includes("外观")
        ? `一位具有${ethnicity}的成年女性`
        : `一位${ethnicity}成年女性`;
    }
    return "";
  }

  /** nodes.py: _person_field_prompt_text */
  function personFieldText(fields, field, density) {
    if (choice(fields, field) === G().EMPTY_CHOICE) return "";
    if (density === "精简") return briefText(fields, field);
    if (density === "标准") return standardText(fields, field);
    return FT()[field][fields[field]];
  }

  /** nodes.py: _person_detail_prompt_text */
  function personDetailText(fields, density) {
    const globals = G();
    const active = [
      ...globals.PERSON_FACE_FIELDS, ...globals.PERSON_EYE_FIELDS, ...globals.PERSON_SKIN_FIELDS,
    ];
    const mode = choice(fields, "妆容模式");
    if (mode === "整体预设") active.push("整体妆容预设");
    else if (mode === "分项自定义") active.push(...globals.MAKEUP_CUSTOM_FIELDS);
    return active
      .map((field) => personFieldText(fields, field, density))
      .filter(Boolean)
      .join("，");
  }

  /** nodes.py: _body_prompt_text */
  function bodyText(fields, density) {
    return G().BODY_OUTPUT_FIELDS
      .map((field) => personFieldText(fields, field, density))
      .filter(Boolean)
      .join("，");
  }

  /** nodes.py: _hair_prompt_text */
  function hairText(fields, density) {
    const globals = G();
    const selected = {};
    for (const field of globals.HAIR_OUTPUT_FIELDS) {
      const value = choice(fields, field);
      if (value !== globals.EMPTY_CHOICE) selected[field] = value;
    }
    if (!Object.keys(selected).length) return "";

    if (density === "详细") {
      return globals.HAIR_OUTPUT_FIELDS
        .filter((field) => has(selected, field))
        .map((field) => FT()[field][selected[field]])
        .join("，");
    }

    const parts = [];
    const color = selected["发色"] || "";
    const length = selected["头发长度"] || "";
    if (color || length) parts.push(`发型为${color}${length}`);
    if (selected["发色色调"]) parts.push(`发色带${selected["发色色调"]}`);
    if (selected["染色方式"]) parts.push(`采用${selected["染色方式"]}`);
    if (selected["发质与卷度"]) parts.push(`发丝呈${selected["发质与卷度"]}`);
    if (selected["发型造型"]) parts.push(`头发${selected["发型造型"]}`);
    if (selected["刘海"]) parts.push(`额前为${selected["刘海"]}`);
    if (selected["头部配饰"]) parts.push(`佩戴${selected["头部配饰"]}`);

    if (density === "精简") {
      return parts.map((part) => part.replace("发型为", "")).join("、");
    }
    return parts.join("，");
  }

  /** nodes.py: _clothing_detail_tail */
  function clothingDetailTail(field, value) {
    const detail = G().CLOTHING_VALUE_TEXT[field][value];
    const at = detail.indexOf("，");
    return at >= 0 ? detail.slice(at + 1) : detail;
  }

  /** nodes.py: _garment_prompt_text */
  function garmentText(fields, density, noun, typeField, colorField, materialField, patternField) {
    const globals = G();
    const selected = {};
    for (const field of [typeField, colorField, materialField, patternField]) {
      const value = choice(fields, field);
      if (value !== globals.EMPTY_CHOICE) selected[field] = value;
    }
    if (!Object.keys(selected).length) return "";

    const garmentType = selected[typeField] || "";
    const color = selected[colorField] || "";
    const material = selected[materialField] || "";
    const pattern = selected[patternField] || "";
    let compactMaterial = material;
    if (
      (material.includes("针织") && garmentType.includes("针织")) ||
      (material.includes("西装") && garmentType.includes("西装")) ||
      (material.includes("牛仔") && garmentType.includes("牛仔"))
    ) {
      compactMaterial = "";
    }
    let compact = [color, compactMaterial, garmentType].filter(Boolean).join("");
    if (!compact) compact = pattern;

    const wears = noun === "连衣裙" || noun === "连体服";
    if (density === "精简") {
      return wears ? `穿${compact}` : `${noun}${compact}`;
    }
    const prefix = wears ? "穿" : (density === "标准" ? noun : `${noun}为`);
    const parts = [`${prefix}${compact}`];
    if (density === "标准") {
      if (pattern) parts.push(`带${pattern}图案`);
      return parts.join("，");
    }
    if (garmentType) parts.push(clothingDetailTail(typeField, garmentType));
    if (material) parts.push(`面料${globals.CLOTHING_VALUE_TEXT[materialField][material]}`);
    if (pattern) parts.push(globals.CLOTHING_VALUE_TEXT[patternField][pattern]);
    return parts.join("，");
  }

  /** nodes.py: _clothing_prompt_text */
  function clothingText(fields, density) {
    const globals = G();
    const mode = choice(fields, "穿搭结构");
    const garments = [];
    if (mode === "连衣裙") {
      const text = garmentText(fields, density, "连衣裙", "连衣裙类型", "连衣裙颜色", "连衣裙材质", "连衣裙图案");
      if (text) garments.push(text);
    } else if (mode === "连体服") {
      const text = garmentText(fields, density, "连体服", "连体服类型", "连体服颜色", "连体服材质", "连体服图案");
      if (text) garments.push(text);
    } else if (mode === "上装＋下装" || mode === "西装套装" || mode === "叠穿造型") {
      const top = garmentText(fields, density, "上装", "上装类型", "上装颜色", "上装材质", "上装图案");
      const bottom = garmentText(fields, density, "下装", "下装类型", "下装颜色", "下装材质", "下装图案");
      garments.push(...[top, bottom].filter(Boolean));
      if (garments.length && mode === "西装套装" && density === "详细") {
        garments.push("组成上下呼应的西装套装");
      } else if (garments.length && mode === "叠穿造型") {
        garments.push("形成层次清楚的叠穿造型");
      }
    } else {
      // 空白画布模式：孤立的服装字段仍然可以单独使用
      for (const field of globals.CLOTHING_BRANCH_FIELDS) {
        const value = choice(fields, field);
        if (value !== globals.EMPTY_CHOICE) garments.push(value);
      }
    }

    const detail = choice(fields, "版型细节");
    if (detail !== globals.EMPTY_CHOICE) {
      garments.push(density === "详细" ? globals.CLOTHING_VALUE_TEXT["版型细节"][detail] : detail);
    }
    for (const field of ["袜装", "鞋履", "服装配件"]) {
      const value = choice(fields, field);
      if (value === globals.EMPTY_CHOICE) continue;
      const rendered = density === "详细" ? globals.CLOTHING_VALUE_TEXT[field][value] : value;
      if (density === "详细") {
        const lead = field === "鞋履" ? "脚穿" : "搭配";
        garments.push(rendered.startsWith("搭配") || rendered.startsWith("脚穿") ? rendered : `${lead}${rendered}`);
      } else {
        garments.push(`搭配${rendered}`);
      }
    }
    return garments.join("，");
  }

  /** nodes.py: _pose_prompt_text */
  function poseText(fields, density) {
    const globals = G();
    const selected = {};
    for (const field of globals.POSE_OUTPUT_FIELDS) {
      const value = choice(fields, field);
      if (value !== globals.EMPTY_CHOICE) selected[field] = value;
    }
    if (!Object.keys(selected).length) return "";

    if (density === "精简") {
      return ["基础姿态", "手部动作", "视线", "表情"]
        .filter((field) => has(selected, field))
        .map((field) => selected[field])
        .join("，");
    }
    if (density === "标准") {
      const parts = [];
      for (const field of globals.POSE_OUTPUT_FIELDS) {
        if (!has(selected, field)) continue;
        let value = selected[field];
        if (field === "画面瞬间" && ["枝叶下", "墙边", "咖啡馆", "沙发上", "窗边", "阳台", "电梯前", "棚拍间隙", "雨中"].some((prefix) => value.startsWith(prefix))) {
          value = `在${value}`;
        } else if (field === "手部动作") {
          value = {
            "签字笔与文件夹": "一手握文件夹，另一手夹签字笔轻触太阳穴",
            "门把手与折扇": "一手握门把，另一手举起折扇",
          }[value] || value;
        }
        parts.push(value);
      }
      return parts.join("，");
    }
    return globals.POSE_OUTPUT_FIELDS
      .filter((field) => has(selected, field))
      .map((field) => globals.POSE_VALUE_TEXT[field][selected[field]])
      .join("，");
  }

  /** nodes.py: _scene_prompt_text */
  function sceneText(fields, density) {
    const globals = G();
    const selected = {};
    for (const field of globals.SCENE_OUTPUT_FIELDS) {
      const value = choice(fields, field);
      if (value !== globals.EMPTY_CHOICE) selected[field] = value;
    }
    if (!Object.keys(selected).length) return "";

    const location = selected["场景地点"] || "";
    const timeSlice = selected["时间切片"] || "";
    const weather = selected["天气状态"] || "";
    const foreground = selected["前景框景"] || "";
    const background = selected["背景环境"] || "";
    const details = selected["环境细节"] || "";
    const surface = selected["空间材质"] || "";
    const spatial = selected["空间层次"] || "";

    if (density === "精简") {
      const parts = [];
      if (location) parts.push(location);
      if (timeSlice) parts.push(timeSlice);
      if (foreground) parts.push(`${foreground}前景`);
      if (background) parts.push(`${background}背景`);
      return parts.join("，");
    }
    if (density === "标准") {
      const parts = [];
      const opening = [];
      if (location) opening.push(`场景位于${location}`);
      if (timeSlice) opening.push(timeSlice);
      if (weather) opening.push(weather);
      if (opening.length) parts.push(opening.join("，"));
      if (foreground) parts.push(`${foreground}前景`);
      if (background) parts.push(`${background}背景`);
      if (details) parts.push(`保留${details}`);
      return parts.join("，");
    }

    const parts = [];
    if (location) parts.push(FT()["场景地点"][location]);
    if (timeSlice) parts.push(FT()["时间切片"][timeSlice]);
    if (weather) parts.push(FT()["天气状态"][weather]);
    if (foreground) parts.push(FT()["前景框景"][foreground]);
    if (background) parts.push(FT()["背景环境"][background]);
    if (details) parts.push(FT()["环境细节"][details]);
    if (surface) parts.push(FT()["空间材质"][surface]);
    if (spatial) parts.push(FT()["空间层次"][spatial]);
    return parts.map((part) => rstrip(part, "，；。 ")).join("；");
  }

  /** nodes.py: _camera_prompt_text */
  function cameraText(fields, density) {
    const globals = G();
    const active = {};
    for (const field of globals.CAMERA_OUTPUT_FIELDS) {
      const value = choice(fields, field);
      if (value !== globals.EMPTY_CHOICE) active[field] = value;
    }
    if (!Object.keys(active).length) return "";

    if (density === "详细") {
      const parts = [];
      for (const field of globals.CAMERA_OUTPUT_FIELDS) {
        const value = active[field];
        if (!value) continue;
        parts.push(field === "拍摄距离" ? `摄影机距离约${value}` : FT()[field][value]);
      }
      return parts.map((part) => rstrip(part, "，；。 ")).join("，");
    }

    const parts = [];
    if (has(active, "景别")) {
      const value = active["景别"];
      const table = globals._CAMERA_SHOT_STANDARD;
      parts.push(has(table, value) ? table[value] : value);
    }
    if (has(active, "画面布局")) parts.push(active["画面布局"]);
    if (has(active, "等效焦段")) {
      const lens = active["等效焦段"];
      parts.push(lens === "手机主摄" ? lens : `${lens}镜头`);
    }
    // 精确距离只留给详细密度，默认提示词里它是冗余信息。
    if (has(active, "机位")) {
      const value = active["机位"];
      const table = globals._CAMERA_ANGLE_STANDARD;
      parts.push(has(table, value) ? table[value] : value);
    }
    if (has(active, "景深")) parts.push(active["景深"]);
    if (has(active, "对焦位置")) parts.push(`对焦${active["对焦位置"]}`);
    return parts.join("，");
  }

  /** nodes.py: _visual_prompt_text */
  function visualText(fields, density) {
    const globals = G();
    const active = {};
    for (const field of globals.VISUAL_OUTPUT_FIELDS) {
      const value = fields[field];
      if (value === undefined || value === globals.EMPTY_CHOICE) continue;
      active[field] = value;
    }
    if (!Object.keys(active).length) return "";

    if (density === "详细") {
      const sections = [];
      for (const group of [globals.LIGHTING_OUTPUT_FIELDS, globals.COLOR_OUTPUT_FIELDS, globals.FINISH_OUTPUT_FIELDS]) {
        const values = group
          .filter((field) => has(active, field))
          .map((field) => rstrip(FT()[field][active[field]], "，；。 "));
        if (values.length) sections.push(values.join("，"));
      }
      return sections.join("；");
    }

    const lighting = [];
    if (has(active, "主光来源")) lighting.push(active["主光来源"]);
    if (has(active, "光线方向")) {
      const direction = `从${active["光线方向"]}`;
      if (lighting.length) lighting[lighting.length - 1] += direction;
      else lighting.push(direction);
    }
    if (has(active, "照明落点")) {
      const target = `照亮${active["照明落点"]}`;
      if (lighting.length) lighting[lighting.length - 1] += target;
      else lighting.push(target);
    }
    const effects = [];
    if (has(active, "光线质地")) effects.push(active["光线质地"]);
    if (has(active, "阴影表现")) effects.push(active["阴影表现"]);
    if (effects.length) lighting.push(`呈现${effects.join("与")}`);

    const color = [];
    if (has(active, "主配色")) color.push(`${active["主配色"]}主配色`);
    if (has(active, "色温倾向")) color.push(active["色温倾向"]);
    if (has(active, "画面对比")) color.push(active["画面对比"]);

    const finish = [];
    const finishDetailFields = ["细节质地", "高光处理", "颗粒质感"];
    if (has(active, "影像风格") && !finishDetailFields.some((field) => has(active, field))) {
      finish.push(active["影像风格"]);
    }
    for (const field of finishDetailFields) {
      if (has(active, field)) finish.push(active[field]);
    }

    const sections = [];
    if (lighting.length) {
      sections.push((density === "精简" ? lighting.slice(0, 2) : lighting).join("，"));
    }
    if (color.length) {
      sections.push((density === "精简" ? color.slice(0, 2) : color).join("，"));
    }
    if (finish.length) {
      sections.push((density === "精简" ? finish.slice(0, 2) : finish).join("、"));
    }
    return sections.join("；");
  }

  /** 片段 key：成句边界，同时用作槽位 id。 */
  const FRAGMENT_KEYS = ["画面基础", "人物身份", "人物细节", "体型", "发型", "服装", "姿态", "场景", "视觉表现", "摄影"];

  /** 每个密度的成句规则：片段按什么顺序、用什么标点拼。 */
  const DENSITY_TEMPLATES = {
    精简: [
      ["画面基础", "；"],
      ["人物身份", "，", "人物细节", "，", "体型", "，", "发型", "，", "服装", "；"],
      ["姿态", "；"],
      ["场景", "；"],
      ["视觉表现", "；"],
      ["摄影", "。"],
    ],
    标准: [
      ["画面基础", "。", "人物身份", "，", "人物细节", "，", "体型", "；"],
      ["发型", "；", "服装", "。"],
      ["人物", "姿态", "。"],
      ["场景", "。"],
      ["视觉表现", "。"],
      ["摄影", "。"],
    ],
    详细: [
      ["画面基础", "，", "人物身份", "，", "人物细节", "，", "体型", "；"],
      ["发型", "；", "服装", "；"],
      ["人物", "姿态", "；"],
      ["场景", "；"],
      ["视觉表现", "；"],
      ["摄影", "。"],
    ],
  };

  /**
   * nodes.py: compose_prompt_text —— 拆成「片段」与「成句模板」两步。
   * 输出与插件逐字一致；片段另外交给槽位区做编辑与单槽重抽。
   */
  ZH.composeParts = function (fields, density) {
    const globals = G();
    if (!globals.PROMPT_DENSITIES.includes(density)) density = "标准";

    const identity = identityText(fields);
    const personDetail = personDetailText(fields, density);
    const body = bodyText(fields, density);

    const controlOnly = globals.CONTROL_ONLY_FIELDS || CONTROL_ONLY_FIELDS;
    const outputFields = globals.FIELD_ORDER.filter((field) => !controlOnly.includes(field));
    const activeClothing = new Set(globals.CLOTHING_MODE_FIELDS[choice(fields, "穿搭结构")] || []);
    const inactiveClothing = new Set(globals.CLOTHING_BRANCH_FIELDS.filter((field) => !activeClothing.has(field)));

    const makeupMode = choice(fields, "妆容模式");
    let inactiveMakeup;
    let hiddenMakeup;
    if (makeupMode === "整体预设") {
      inactiveMakeup = new Set(globals.MAKEUP_CUSTOM_FIELDS);
      hiddenMakeup = inactiveMakeup;
    } else if (makeupMode === "分项自定义") {
      inactiveMakeup = new Set(["整体妆容预设"]);
      hiddenMakeup = inactiveMakeup;
    } else {
      inactiveMakeup = new Set(["整体妆容预设", ...globals.MAKEUP_CUSTOM_FIELDS]);
      // 空白画布模式没有激活的依赖分支，此时显式选中的妆容原子仍然单独可用。
      hiddenMakeup = new Set();
    }

    const optional = new Set([
      ...globals.HAIR_ADVANCED_FIELDS, "头部配饰", ...inactiveMakeup,
      ...globals.CLOTHING_OPTIONAL_FIELDS, ...inactiveClothing,
      "天气状态", "空间材质",
    ]);

    const blankCanvas = outputFields.some(
      (field) => !optional.has(field) && fields[field] === globals.EMPTY_CHOICE
    );

    if (blankCanvas) {
      const selectedFields = outputFields.filter((field) => {
        const value = fields[field];
        return value !== undefined && value !== globals.EMPTY_CHOICE && Boolean(value) &&
          !placeholderValues(field).includes(value);
      });
      if (!selectedFields.length && !identity) return { parts: [], template: { kind: "join", sep: "；", tail: "。" } };

      const formatter = density === "精简" ? (field) => briefText(fields, field)
        : density === "标准" ? (field) => standardText(fields, field)
        : (field) => fullText(fields, field);

      const groupTextOrAtomicFallback = (groupText, groupFields, inactiveFields) => {
        const renderedGroup = rstrip(groupText, "，；。 ");
        if (renderedGroup) return renderedGroup;
        const inactive = new Set(inactiveFields || []);
        const atomic = [];
        for (const groupField of groupFields) {
          if (!selectedFields.includes(groupField) || inactive.has(groupField)) continue;
          const rendered = rstrip(formatter(groupField), "，；。 ");
          if (rendered) atomic.push(rendered);
        }
        return atomic.join("，");
      };

      const parts = [];
      const added = {
        identity: false, personDetail: false, body: false, hair: false,
        clothing: false, pose: false, scene: false, camera: false, visual: false,
      };
      for (const field of outputFields) {
        if (globals.IDENTITY_FIELDS.includes(field)) {
          if (!added.identity) {
            const rendered = groupTextOrAtomicFallback(identity, globals.IDENTITY_FIELDS);
            if (rendered) parts.push({ key: "人物身份", label: "人物身份", text: rendered });
            added.identity = true;
          }
          continue;
        }
        if (globals.PERSON_DETAIL_OUTPUT_FIELDS.includes(field)) {
          if (!added.personDetail) {
            const rendered = groupTextOrAtomicFallback(personDetail, globals.PERSON_DETAIL_OUTPUT_FIELDS, hiddenMakeup);
            if (rendered) parts.push({ key: "人物细节", label: "人物细节", text: rendered });
            added.personDetail = true;
          }
          continue;
        }
        if (globals.BODY_OUTPUT_FIELDS.includes(field)) {
          if (!added.body) {
            const rendered = groupTextOrAtomicFallback(body, globals.BODY_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "体型", label: "体型", text: rendered });
            added.body = true;
          }
          continue;
        }
        if (globals.POSE_OUTPUT_FIELDS.includes(field)) {
          if (!added.pose) {
            const rendered = groupTextOrAtomicFallback(poseText(fields, density), globals.POSE_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "姿态", label: "姿态", text: rendered });
            added.pose = true;
          }
          continue;
        }
        if (globals.SCENE_OUTPUT_FIELDS.includes(field)) {
          if (!added.scene) {
            const rendered = groupTextOrAtomicFallback(sceneText(fields, density), globals.SCENE_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "场景", label: "场景", text: rendered });
            added.scene = true;
          }
          continue;
        }
        if (globals.CAMERA_OUTPUT_FIELDS.includes(field)) {
          if (!added.camera) {
            const rendered = groupTextOrAtomicFallback(cameraText(fields, density), globals.CAMERA_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "摄影", label: "摄影", text: rendered });
            added.camera = true;
          }
          continue;
        }
        if (globals.VISUAL_OUTPUT_FIELDS.includes(field)) {
          if (!added.visual) {
            const rendered = groupTextOrAtomicFallback(visualText(fields, density), globals.VISUAL_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "视觉表现", label: "视觉表现", text: rendered });
            added.visual = true;
          }
          continue;
        }
        if (globals.CLOTHING_OUTPUT_FIELDS.includes(field)) {
          if (!added.clothing) {
            const rendered = groupTextOrAtomicFallback(clothingText(fields, density), globals.CLOTHING_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "服装", label: "服装", text: rendered });
            added.clothing = true;
          }
          continue;
        }
        if (globals.HAIR_OUTPUT_FIELDS.includes(field)) {
          if (!added.hair) {
            const rendered = groupTextOrAtomicFallback(hairText(fields, density), globals.HAIR_OUTPUT_FIELDS);
            if (rendered) parts.push({ key: "发型", label: "发型", text: rendered });
            added.hair = true;
          }
          continue;
        }
        if (fields[field] !== globals.EMPTY_CHOICE) {
          parts.push({ key: field, label: field, text: rstrip(formatter(field), "，；。 ") });
        }
      }
      return { parts, template: { kind: "join", sep: "；", tail: "。" } };
    }

    const hair = hairText(fields, density);
    const clothing = clothingText(fields, density);
    const pose = poseText(fields, density);
    const scene = sceneText(fields, density);
    const camera = cameraText(fields, density);
    const visual = visualText(fields, density);

    const base = density === "详细"
      ? `${fullText(fields, "画面比例")}，${fullText(fields, "成像媒介")}，${fullText(fields, "写真主题")}`
      : `${briefText(fields, "画面比例")}，${briefText(fields, "成像媒介")}，${briefText(fields, "写真主题")}`;

    const texts = {
      画面基础: base,
      人物身份: identity,
      人物细节: personDetail,
      体型: body,
      发型: hair,
      服装: clothing,
      姿态: pose,
      场景: scene,
      视觉表现: visual,
      摄影: camera,
    };
    const parts = FRAGMENT_KEYS.map((key) => ({ key, label: key, text: texts[key] }));
    return { parts, template: { kind: "chunks", chunks: DENSITY_TEMPLATES[density] } };
  };

  /**
   * 把片段拼成提示词。overrides 里有的 key 用覆盖文本，槽位区的手工编辑就靠它生效。
   *
   * 覆盖文本（手改 / 拆解 / 看图写词）常自带句读，而模板自己还会补标点，两头都带就会
   * 拼出「。。」「。，」。这里只削覆盖文本的两端；词库自己产的片段原样不动，逐字比对不受影响。
   */
  const OVERRIDE_TRIM = /^[\s，,；;。.、]+|[\s，,；;。.、]+$/g;

  ZH.assemble = function (parts, template, overrides) {
    const override = overrides || {};
    const textOf = (part) => (Object.prototype.hasOwnProperty.call(override, part.key)
      ? String(override[part.key] === null || override[part.key] === undefined ? "" : override[part.key])
        .replace(OVERRIDE_TRIM, "")
      : part.text);

    if (template.kind === "join") {
      const texts = parts.map(textOf).filter(Boolean);
      return texts.length ? `${texts.join(template.sep)}${template.tail}` : "";
    }

    const map = {};
    for (const part of parts) map[part.key] = textOf(part);
    let out = "";
    for (const chunk of template.chunks) {
      for (const item of chunk) {
        out += Object.prototype.hasOwnProperty.call(map, item) ? map[item] : item;
      }
    }
    return out;
  };

  /** nodes.py: compose_prompt_text */
  ZH.compose = function (fields, density) {
    const { parts, template } = ZH.composeParts(fields, density);
    return ZH.assemble(parts, template, null);
  };

  /** nodes.py: join_prompt_text */
  ZH.joinPrompt = function (freePrompt, structuredPrompt, position) {
    const freeText = freePrompt === null || freePrompt === undefined ? "" : freePrompt;
    const structuredText = structuredPrompt === null || structuredPrompt === undefined ? "" : structuredPrompt;
    if (freeText === "") return structuredText;
    if (structuredText === "") return freeText;

    const structuredFirst = position === "结构化模块在前";
    const first = structuredFirst ? structuredText : freeText;
    const second = structuredFirst ? freeText : structuredText;

    const lastChar = rstrip(first, " \t\r\n").slice(-1);
    const separator = SEPARATOR_CHARS.includes(lastChar) ? "" : "；";
    return `${first}${separator}${second}`;
  };

  /** nodes.py: build_prompt 里的画面比例 → 推荐宽高 */
  ZH.aspectSize = function (fields, preset) {
    const globals = G();
    let aspect = fields["画面比例"];
    if (!has(globals.ASPECT_RESOLUTIONS, aspect)) {
      const presets = globals.PRESETS || {};
      const presetValues = has(presets, preset) ? presets[preset] : globals.CUSTOM_DEFAULTS;
      aspect = presetValues["画面比例"];
    }
    const size = globals.ASPECT_RESOLUTIONS[aspect];
    return [size[0], size[1]];
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
