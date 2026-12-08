/**
 * 网页版 UI：核心字段视图 + 变体工作台。
 *
 * 两档视图：
 *   默认 —— 只铺核心字段，其余折叠进「高级」（默认收起）；
 *   「显示全部字段」打开 —— 回到插件那样的 8 模块全量视图（逐字比对时用）。
 */
(function (global) {
  const ZH = global.ZH;
  const G = () => ZH.T.globals;
  const FOLLOW = "跟随预设";
  const RANDOM = "随机抽取";
  const EMPTY = "不使用";

  const MODULE_FIELD_GROUPS = {
    画面基础: ["画面比例", "成像媒介", "写真大类", "写真主题"],
    人物: [
      "年龄阶段", "族裔大类", "地域族裔分支", "脸型", "轮廓细节", "眼型", "瞳色", "眼睑特征",
      "肤色", "肤质", "妆容模式", "整体妆容预设", "底妆质感", "眼影色系", "眼线造型", "唇妆颜色",
      "唇面质感", "基础身形", "身量观感", "线条重点",
    ],
    发型: ["发色模式", "发色", "发色色调", "染色方式", "头发长度", "发质与卷度", "发型造型", "刘海", "头部配饰"],
    服装: [
      "穿搭结构", "连衣裙类型", "连衣裙颜色", "连衣裙材质", "连衣裙图案",
      "连体服类型", "连体服颜色", "连体服材质", "连体服图案",
      "上装类型", "上装颜色", "上装材质", "上装图案", "下装类型", "下装颜色", "下装材质", "下装图案",
      "版型细节", "袜装", "鞋履", "服装配件",
    ],
    姿态动作: ["画面瞬间", "基础姿态", "身体方向", "身体重心", "肩颈状态", "手部动作", "腿部动作", "头部方向", "视线", "表情"],
    场景: ["场景大类", "场景地点", "时间切片", "天气状态", "前景框景", "背景环境", "环境细节", "空间材质", "空间层次"],
    摄影: ["景别", "画面布局", "等效焦段", "拍摄距离", "机位", "景深", "对焦位置"],
    视觉表现: ["主光来源", "光线方向", "光线质地", "照明落点", "阴影表现", "主配色", "色温倾向", "画面对比", "影像风格", "细节质地", "高光处理", "颗粒质感"],
  };

  // 核心字段：主界面只铺这些。服装那组的分支字段跟着当前「穿搭结构」走。
  const CORE_GROUPS = [
    { name: "人物", fields: ["年龄阶段", "族裔大类", "地域族裔分支", "脸型", "眼型", "肤色", "肤质", "妆容模式", "整体妆容预设", "基础身形"] },
    { name: "服装", fields: ["穿搭结构", "版型细节", "服装配件"] },
    { name: "姿态动作", fields: ["画面瞬间", "基础姿态", "身体方向", "身体重心", "肩颈状态", "手部动作", "腿部动作", "头部方向", "视线", "表情"] },
    { name: "场景", fields: ["场景大类", "场景地点", "时间切片", "前景框景", "背景环境", "环境细节"] },
    { name: "光线", fields: ["主光来源", "光线方向", "光线质地", "照明落点", "阴影表现"] },
    { name: "摄影", fields: ["景别", "画面布局", "等效焦段", "机位", "景深", "对焦位置"] },
    { name: "色彩", fields: ["主配色", "色温倾向", "画面对比"] },
  ];

  // 与插件前端一致：局部微调只动 18 个字段，同主题重拍动 69 个，跨风格混搭动全部
  const LIGHT_RANDOM_FIELDS = [
    "画面瞬间", "基础姿态", "身体方向", "身体重心", "肩颈状态",
    "手部动作", "腿部动作", "头部方向", "视线", "表情",
    "光线质地", "阴影表现", "主配色", "色温倾向", "画面对比", "细节质地", "高光处理", "颗粒质感",
  ];
  const ALL_FIELDS = Object.values(MODULE_FIELD_GROUPS).flat();
  const THEME_EXCLUDED = new Set(["画面比例", "写真大类", "写真主题", ...MODULE_FIELD_GROUPS["人物"]]);
  const STANDARD_RANDOM_FIELDS = ALL_FIELDS.filter((name) => !THEME_EXCLUDED.has(name));

  // 采样参数没有界面了：变体 JSON 里的 params 固定用这套默认值（tools/run_variants.py 读它出图）。
  const DEFAULT_PARAMS = {
    model: "Z-image_🔥NSFW🔥_v2_fp8.safetensors",
    steps: 8,
    cfg: 1.0,
    sampler: "euler_ancestral",
    scheduler: "beta",
    seed: 1000,
    width: 0,
    height: 0,
  };

  const state = {
    preset: "",
    density: "",
    scope: "",
    seed: "0",
    free: "",
    join: "",
    module: "姿态动作",
    requested: {},
    onlyModule: null,
    slotOverrides: {},
    slotFavs: {},
    favOpen: null,
    favMsg: "",
    dismantleOpen: false,
    dismantleResult: null,
    dismantleUndo: null,
    dismantleMsg: "",
    dismantleBusy: false,
    // 填入后槽位标题旁那一句结果/撤回提示（浮层关掉后它得留在页面上）
    slotsNote: "",
    // 这次拆解是从哪发起："" = 工作台粘贴框，否则是素材 id。弹窗靠它判断结果是不是当前这条的
    dismantleFrom: "",
    // 拆解时用的原文与引擎：存档里要记，素材改过之后靠原文比对判断这份是不是旧的
    dismantleSource: "",
    dismantleEngine: "",
    visionBusy: false,
    uploadBusy: false,
    assetBusy: false,
    ai: { provider: "", entries: {}, useModel: false },
    settingsSection: "models",
    settingsEditing: null,
    settingsAdding: false,
    libWidth: 300,
    lib: { handle: null, assets: [], tags: [], query: "", note: "", active: null },
    // 反推图词 = 看图写词的另一个后端。这一层只存配置，功能入口还没接
    reverse: { url: "http://127.0.0.1:8188", workflow: "", imageNode: "", textNode: "", enabled: false, presetVersion: "" },
    reverseEditing: false,
    reverseMigrated: false,
    reverseBackup: false,
    // 素材详情里记住的后端：提供商 id 或 "comfyui"；空 = 跟着设置里的当前提供商
    assetBackend: "",
    showAll: false,
    params: { ...DEFAULT_PARAMS },
    sizeManual: { width: false, height: false },
    variants: [],
    pending: null,
  };

  // 自由提示词也是一格，只是没有词库、不能随机。
  const FREE_KEY = "__free__";

  const el = (id) => document.getElementById(id);

  function fieldOptions(field) {
    return [FOLLOW, RANDOM, EMPTY, ...(G().FIELD_OPTIONS[field] || [])];
  }

  function currentValue(field) {
    if (Object.prototype.hasOwnProperty.call(state.requested, field)) return state.requested[field];
    const presetValues = ZH.T.presetValues[state.preset] || {};
    return presetValues[field] ?? FOLLOW;
  }

  function setValue(field, value) {
    state.requested[field] = value;
  }

  function visibleFields() {
    const hidden = new Set();
    const makeup = currentValue("妆容模式");
    if (makeup === "整体预设") G().MAKEUP_CUSTOM_FIELDS.forEach((f) => hidden.add(f));
    else if (makeup === "分项自定义") hidden.add("整体妆容预设");
    const hairMode = currentValue("发色模式");
    if (hairMode === "基础发色") G().HAIR_ADVANCED_FIELDS.forEach((f) => hidden.add(f));
    const mode = currentValue("穿搭结构");
    const branch = G().CLOTHING_MODE_FIELDS[mode];
    if (branch) G().CLOTHING_BRANCH_FIELDS.forEach((f) => { if (!branch.includes(f)) hidden.add(f); });
    return hidden;
  }

  function filteredOptions(field) {
    const all = fieldOptions(field);
    const value = currentValue(field);
    let allowed = null;
    if (field === "写真主题") {
      const category = currentValue("写真大类");
      allowed = G().THEME_OPTIONS_BY_CATEGORY[category];
    } else if (field === "地域族裔分支") {
      const category = currentValue("族裔大类");
      allowed = G().ETHNICITY_BRANCHES_BY_CATEGORY[category];
    } else if (field === "场景地点") {
      const category = currentValue("场景大类");
      allowed = G().SCENE_LOCATIONS_BY_CATEGORY[category];
    }
    if (!allowed) return all;
    return all.filter((option) => [FOLLOW, RANDOM, EMPTY].includes(option) || allowed.includes(option));
  }

  function renderModules() {
    const nav = el("modules");
    nav.innerHTML = "";
    for (const name of Object.keys(MODULE_FIELD_GROUPS)) {
      const button = document.createElement("button");
      button.textContent = name;
      button.className = name === state.module ? "active" : "";
      button.onclick = () => {
        state.module = name;
        renderModules();
        renderFields();
      };
      nav.appendChild(button);
    }
  }

  /** 核心分组：服装那组的类型/颜色/材质/图案跟着当前「穿搭结构」分支走。 */
  function coreGroups() {
    const branch = G().CLOTHING_MODE_FIELDS[currentValue("穿搭结构")] || [];
    return CORE_GROUPS.map((group) => {
      if (group.name !== "服装") return group;
      const fields = [];
      for (const field of group.fields) {
        fields.push(field);
        if (field === "穿搭结构") fields.push(...branch);
      }
      return { name: group.name, fields };
    });
  }

  function groupHead(text) {
    const head = document.createElement("div");
    head.className = "group-head";
    head.textContent = text;
    return head;
  }

  function fieldRow(field, hidden) {
    const row = document.createElement("div");
    row.className = "field" + (hidden ? " hidden" : "");
    const label = document.createElement("label");
    label.textContent = field;
    const select = document.createElement("select");
    for (const option of filteredOptions(field)) {
      const optionElement = document.createElement("option");
      optionElement.value = option;
      optionElement.textContent = option;
      select.appendChild(optionElement);
    }
    select.value = currentValue(field);
    if (select.value !== currentValue(field)) select.value = FOLLOW;
    select.onchange = () => {
      setValue(field, select.value);
      renderFields();
      update();
    };
    row.appendChild(label);
    row.appendChild(select);
    return row;
  }

  function renderFields() {
    const hidden = visibleFields();
    const coreBox = el("moduleFields");
    const advBox = el("advancedFields");
    coreBox.innerHTML = "";
    advBox.innerHTML = "";

    if (state.showAll) {
      el("modules").hidden = false;
      el("onlyModule").hidden = false;
      el("advanced").hidden = true;
      renderModules();
      for (const field of MODULE_FIELD_GROUPS[state.module]) {
        coreBox.appendChild(fieldRow(field, hidden.has(field)));
      }
      return;
    }

    el("modules").hidden = true;
    el("onlyModule").hidden = true;
    el("advanced").hidden = false;

    const core = coreGroups();
    const coreSet = new Set(core.flatMap((group) => group.fields));
    for (const group of core) {
      const visible = group.fields.filter((field) => !hidden.has(field));
      if (!visible.length) continue;
      coreBox.appendChild(groupHead(group.name));
      for (const field of visible) coreBox.appendChild(fieldRow(field, false));
    }

    let count = 0;
    let current = null;
    for (const [moduleName, fields] of Object.entries(MODULE_FIELD_GROUPS)) {
      for (const field of fields) {
        if (coreSet.has(field) || hidden.has(field)) continue;
        if (current !== moduleName) {
          current = moduleName;
          advBox.appendChild(groupHead(moduleName));
        }
        advBox.appendChild(fieldRow(field, false));
        count += 1;
      }
    }
    el("advancedCount").textContent = `（${count} 项）`;
  }

  function buildPrompt() {
    const resolved = ZH.resolve(state.preset, state.scope, state.seed, { ...state.requested });
    const { parts, template } = ZH.composeParts(resolved, state.density);
    const structured = ZH.assemble(parts, template, state.slotOverrides);
    const prompt = ZH.joinPrompt(state.free, structured, state.join);
    const size = ZH.aspectSize(resolved, state.preset);
    return { prompt, size, parts, resolved };
  }

  function update(options) {
    const rerender = !options || options.slots !== false;
    const { prompt, size, parts } = buildPrompt();
    el("prompt").value = prompt;
    syncSize(size);
    if (rerender) renderSlots(parts);
    save();
    syncVision();
  }

  /** 槽位区：提示词按结构切开的格子，一格一行，可编辑、可单独重抽。 */
  function renderSlots(parts) {
    const box = el("slots");
    if (!box) return;
    const scroll = box.scrollTop;
    box.innerHTML = "";

    box.appendChild(slotRow({
      key: FREE_KEY,
      label: "自由提示词",
      text: state.free,
      random: false,
    }));

    for (const part of parts) {
      const edited = Object.prototype.hasOwnProperty.call(state.slotOverrides, part.key);
      box.appendChild(slotRow({
        key: part.key,
        label: part.label,
        text: edited ? state.slotOverrides[part.key] : part.text,
        random: true,
        edited,
      }));
    }
    box.scrollTop = scroll;
  }

  function slotRow(options) {
    const row = document.createElement("div");
    row.className = "slot" + (options.edited ? " edited" : "");

    const label = document.createElement("span");
    label.className = "slot-label";
    label.textContent = options.label;
    row.appendChild(label);

    const area = document.createElement("textarea");
    area.className = "slot-text";
    area.rows = 2;
    area.value = options.text;
    area.placeholder = options.key === FREE_KEY ? "自己写的中文正向提示词" : "（这一格没有内容）";
    row.appendChild(area);

    const ops = document.createElement("div");
    ops.className = "slot-ops";
    const favs = state.slotFavs[options.key] || [];
    const book = document.createElement("button");
    book.className = "ghost mini";
    book.textContent = favs.length ? `📚${favs.length}` : "📚";
    book.title = `收藏这一格的文字，最多 ${FAV_LIMIT} 条`;
    book.onclick = () => toggleFavs(options.key);
    ops.appendChild(book);

    let restore = null;
    if (options.random) {
      const deps = ZH.slotDeps(options.key);
      const roll = document.createElement("button");
      roll.className = "ghost mini";
      roll.textContent = "🎲";
      roll.title = deps.length ? `随机更换（连带重抽：${deps.join("、")}）` : "随机更换";
      roll.onclick = () => rerollSlot(options.key);
      ops.appendChild(roll);

      restore = document.createElement("button");
      restore.className = "ghost mini";
      restore.textContent = "↺";
      restore.title = "还原成字段生成的内容";
      restore.disabled = !options.edited;
      restore.onclick = () => {
        delete state.slotOverrides[options.key];
        update();
      };
      ops.appendChild(restore);
    } else {
      const clear = document.createElement("button");
      clear.className = "ghost mini";
      clear.textContent = "✕";
      clear.title = "清空自由提示词";
      clear.onclick = () => {
        state.free = "";
        update();
      };
      ops.appendChild(clear);
    }
    row.appendChild(ops);

    // 改字的时候不重画整块（会把光标弄丢），就地更新这一行的状态。
    area.oninput = () => {
      if (options.key === FREE_KEY) {
        state.free = area.value;
      } else {
        state.slotOverrides[options.key] = area.value;
        row.classList.add("edited");
        if (restore) restore.disabled = false;
      }
      update({ slots: false });
    };
    return row;
  }

  /** 槽位收藏：一个槽位一套，最多 20 条（见 CONTEXT.md「槽位收藏」）。 */
  const FAV_LIMIT = 20;

  /** 这一格现在看到的文字与名字：有覆盖就是覆盖，否则是字段组算出来的。 */
  function slotInfo(key) {
    if (key === FREE_KEY) return { label: "自由提示词", text: state.free };
    const edited = Object.prototype.hasOwnProperty.call(state.slotOverrides, key);
    const part = buildPrompt().parts.find((item) => item.key === key);
    return { label: part ? part.label : key, text: edited ? state.slotOverrides[key] : (part ? part.text : "") };
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function toggleFavs(key) {
    state.favOpen = state.favOpen === key ? null : key;
    state.favMsg = "";
    renderFavs();
  }

  /** 收藏面板挂在 #slots 外面，所以重画槽位不会把它冲掉。 */
  function renderFavs() {
    const box = el("slotFavs");
    if (!box) return;
    box.innerHTML = "";
    box.hidden = !state.favOpen;
    if (!state.favOpen) return;

    const key = state.favOpen;
    const list = state.slotFavs[key] || [];

    const head = document.createElement("div");
    head.className = "fav-head";
    const title = document.createElement("span");
    title.textContent = `${slotInfo(key).label} · 收藏 ${list.length}/${FAV_LIMIT}`;
    head.appendChild(title);

    const add = document.createElement("button");
    add.className = "ghost mini";
    add.textContent = "＋ 存下当前这段";
    add.onclick = () => addFav(key);
    head.appendChild(add);

    const close = document.createElement("button");
    close.className = "ghost mini";
    close.textContent = "收起";
    close.onclick = () => toggleFavs(key);
    head.appendChild(close);
    box.appendChild(head);

    const note = document.createElement("div");
    note.className = "note";
    note.textContent = state.favMsg || "";
    box.appendChild(note);

    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "note";
      empty.textContent = "这一格还没有收藏。";
      box.appendChild(empty);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "variant-list";
    list.forEach((entry, index) => {
      const row = document.createElement("div");
      row.className = "variant";

      const text = document.createElement("div");
      text.className = "fav-text";
      text.textContent = entry.text;
      row.appendChild(text);

      const meta = document.createElement("div");
      meta.className = "variant-meta";
      meta.textContent = `${formatTime(entry.at)} · ${entry.source === "edited" ? "手改" : "字段生成"}`;
      row.appendChild(meta);

      const ops = document.createElement("div");
      ops.className = "variant-ops";
      const use = document.createElement("button");
      use.className = "ghost mini";
      use.textContent = "用这条";
      use.title = "放进这个槽位（等同手改，↺ 可还原）";
      use.onclick = () => applyFav(key, index);
      ops.appendChild(use);
      const drop = document.createElement("button");
      drop.className = "ghost mini";
      drop.textContent = "✕";
      drop.title = "删掉这条收藏";
      drop.onclick = () => removeFav(key, index);
      ops.appendChild(drop);
      row.appendChild(ops);

      wrap.appendChild(row);
    });
    box.appendChild(wrap);
  }

  function addFav(key) {
    const text = (slotInfo(key).text || "").trim();
    if (!text) {
      state.favMsg = "这一格没有内容，没什么可存的。";
      renderFavs();
      return;
    }
    const list = state.slotFavs[key] || (state.slotFavs[key] = []);
    const at = new Date().toISOString();
    const source = key === FREE_KEY || Object.prototype.hasOwnProperty.call(state.slotOverrides, key)
      ? "edited"
      : "generated";
    const same = list.findIndex((entry) => entry.text === text);
    if (same >= 0) {
      const [entry] = list.splice(same, 1);
      entry.at = at;
      list.unshift(entry);
      state.favMsg = "这条已经在收藏里了，已移到最前。";
    } else if (list.length >= FAV_LIMIT) {
      state.favMsg = `这个槽位的收藏已满 ${FAV_LIMIT} 条，先删一条再存。`;
    } else {
      list.unshift({ text, at, source });
      state.favMsg = "已收藏。";
    }
    update();
    renderFavs();
  }

  function applyFav(key, index) {
    const list = state.slotFavs[key] || [];
    const entry = list[index];
    if (!entry) return;
    if (key === FREE_KEY) state.free = entry.text;
    else state.slotOverrides[key] = entry.text;
    list.splice(index, 1);
    entry.at = new Date().toISOString();
    list.unshift(entry);
    state.favMsg = "已放进这一格，↺ 可还原。";
    update();
    renderFavs();
  }

  function removeFav(key, index) {
    const list = state.slotFavs[key] || [];
    if (!list[index]) return;
    list.splice(index, 1);
    state.favMsg = "已删掉一条。";
    update();
    renderFavs();
  }

  /** 提示词拆解：面板只负责输入和预览，判定全在 ZH.dismantle（纯离线）。 */
  function previewCard(title, text) {
    const row = document.createElement("div");
    row.className = "variant";
    const head = document.createElement("div");
    head.className = "variant-title";
    head.textContent = title;
    row.appendChild(head);
    const body = document.createElement("div");
    body.className = "fav-text";
    body.textContent = text || "";
    row.appendChild(body);
    return { row, body };
  }

  /** 逐格预览 + 未归类下拉。工作台面板和素材详情共用这一份，只是容器不同。 */
  function renderDismantleList(container, result, onAssigned) {
    container.innerHTML = "";
    if (!result) return;
    for (const key of ZH.DISMANTLE_SLOT_ORDER) {
      if (!result.slots[key]) continue;
      container.appendChild(previewCard(key, result.slots[key]).row);
    }
    if (!result.unmatched.length) return;

    const card = previewCard(`未归类（${result.unmatched.length}）· 每条右边选一格，或留在未归类`, "");
    for (const clause of result.unmatched) {
      const pick = document.createElement("select");
      pick.className = "unmatched-pick";
      pick.innerHTML = '<option value="">未归类</option>' +
        ZH.DISMANTLE_SLOT_ORDER.map((slot) => `<option>${slot}</option>`).join("");
      pick.onchange = () => {
        if (!pick.value) return;
        const at = result.unmatched.indexOf(clause);
        if (at >= 0) result.unmatched.splice(at, 1);
        result.slots[pick.value] = result.slots[pick.value]
          ? `${result.slots[pick.value]}，${clause}`
          : clause;
        onAssigned(clause, pick.value);
      };
      const line = document.createElement("div");
      line.className = "unmatched-line";
      const text = document.createElement("span");
      text.textContent = clause;
      line.appendChild(text);
      line.appendChild(pick);
      card.body.appendChild(line);
    }
    container.appendChild(card.row);
  }

  function renderDismantle() {
    const overlay = el("dismantleOverlay");
    if (!overlay) return;
    overlay.hidden = !state.dismantleOpen;
    el("dismantleFill").disabled = !state.dismantleResult;
    el("dismantleUndo").disabled = !state.dismantleUndo;
    el("dismantleRun").disabled = state.dismantleBusy;
    el("dismantleRedo").hidden = !(state.dismantleResult && state.dismantleFrom);
    el("dismantleUseModel").checked = Boolean(state.ai.useModel);
    el("dismantleNote").textContent = state.dismantleMsg || "";
    el("slotsNote").textContent = state.slotsNote || "";
    renderDismantleList(el("dismantleOut"), state.dismantleResult, onDismantleAssigned);
  }

  function onDismantleAssigned(clause, slot) {
    state.dismantleMsg = `「${clause}」指给了「${slot}」，确认后点「填入槽位」。`;
    renderDismantle();
    void saveDismantle();
  }

  function openDismantle() {
    state.dismantleOpen = true;
    renderDismantle();
  }

  function closeDismantle() {
    state.dismantleOpen = false;
    renderDismantle();
  }

  function toggleDismantle() {
    if (state.dismantleOpen) closeDismantle();
    else openDismantle();
  }

  /**
   * 两个入口共用：跑拆解、落结果、写一句说明。
   * engine="model" 强制先问模型（素材详情那个按钮的默认值），不传则跟随「用模型拆」勾选框；
   * 任何一步失败都退回规则，绝不让拆解什么都不出。
   */
  async function dismantleInto(text, from, engine) {
    if (state.dismantleBusy) return null;
    const useModel = engine === "model" || Boolean(state.ai.useModel);
    const ai = currentAi();
    state.dismantleFrom = from;
    state.dismantleBusy = useModel;
    if (useModel) state.dismantleMsg = `正在用 ${ai.provider.name} / ${ai.model} 拆……`;
    renderDismantle();
    try {
      let result;
      let note = "";
      let engine = "rule";
      if (!useModel) {
        result = ZH.dismantle(text);
      } else if (!aiReady()) {
        result = ZH.dismantle(text);
        note = "模型还没配好（设置里要 Base URL + API Key + 模型），已按规则拆。";
      } else {
        try {
          const clauses = ZH.splitClauses(text);
          const response = await fetch(ZH.llmChatUrl(ai.baseURL), {
            method: "POST",
            headers: { ...ZH.llmAuthHeaders(ai.apiKey), "Content-Type": "application/json" },
            body: JSON.stringify({
              model: ai.model,
              temperature: 0,
              messages: [{ role: "user", content: ZH.llmClassifierPrompt(clauses) }],
            }),
          });
          if (!response.ok) throw await httpError(response, "拆解");
          const data = await response.json();
          const parsed = ZH.llmParseLabels(data?.choices?.[0]?.message?.content, clauses.length);
          if (parsed.error) throw new Error(parsed.error);
          result = ZH.llmMerge(clauses, parsed.labels);
          engine = "model";
        } catch (error) {
          result = ZH.dismantle(text);
          note = `模型没成功（${(error && error.message) || "请求失败"}），已按规则拆。`;
        }
      }
      state.dismantleSource = text;
      state.dismantleEngine = engine;
      state.dismantleResult = result;
      state.dismantleMsg = ZH.dismantleSummary(result, note);
      await saveDismantle();
      return result;
    } finally {
      state.dismantleBusy = false;
      renderDismantle();
    }
  }

  async function runDismantle() {
    const text = el("dismantleText").value;
    if (!text.trim()) {
      state.dismantleMsg = "先粘一段提示词进来。";
      renderDismantle();
      return;
    }
    await dismantleInto(text, "");
  }

  /**
   * 填入：拆出的格子覆盖槽位文字，其余保持；一次可撤回。
   * 填完收起浮层，滚回槽位，并在槽位标题旁留一句结果与撤回入口。
   */
  function fillDismantle() {
    const result = state.dismantleResult;
    if (!result) return;
    const source = state.dismantleFrom
      ? state.lib.assets.find((item) => item.id === state.dismantleFrom)
      : null;
    const title = source ? (source.metadata && source.metadata.title) || source.id : "";
    const count = Object.keys(result.slots).length;
    state.dismantleUndo = { ...state.slotOverrides };
    for (const key of Object.keys(result.slots)) state.slotOverrides[key] = result.slots[key];
    state.dismantleOpen = false;
    state.slotsNote = `已${source ? `从素材「${title}」` : ""}填入 ${count} 格 · 打开「拆解提示词」可 ↩ 撤回`;
    update();
    renderDismantle();
    el("slots").scrollIntoView({ block: "start" });
  }

  function undoDismantle() {
    if (!state.dismantleUndo) return;
    state.slotOverrides = { ...state.dismantleUndo };
    state.dismantleUndo = null;
    state.dismantleMsg = "已撤回本次拆解，槽位回到拆解前。";
    state.slotsNote = "已撤回本次拆解，槽位回到拆解前。";
    update();
    renderDismantle();
  }

  /** 拆解存档：只存从素材进来的那份；粘一段文字没有身份，不落盘。 */
  async function saveDismantle() {
    if (!state.dismantleFrom || !state.dismantleResult || !state.lib.handle) return;
    try {
      await ZH.libSetDismantle(state.lib.handle, state.dismantleFrom, {
        created_at: new Date().toISOString(),
        engine: state.dismantleEngine,
        source: state.dismantleSource,
        result: state.dismantleResult,
      });
    } catch (error) {
      state.dismantleMsg = `${state.dismantleMsg}（存档没写成：${error.message}）`;
      renderDismantle();
    }
  }

  /**
   * 有存档就先显示存档，不调模型。素材提示词后来改过只提示一句，不偷偷重拆。
   * 返回 true 表示显示的是存档。
   */
  async function showSavedDismantle(id, text) {
    if (!state.lib.handle) return false;
    let saved = null;
    try {
      saved = await ZH.libReadDismantle(state.lib.handle, id);
    } catch (error) {
      saved = null;
    }
    if (!saved || !saved.result) return false;
    state.dismantleFrom = id;
    state.dismantleSource = saved.source || "";
    state.dismantleEngine = saved.engine || "";
    state.dismantleResult = saved.result;
    const when = String(saved.created_at || "").slice(0, 16).replace("T", " ");
    const stale = Boolean(saved.source && text && saved.source.trim() !== text.trim());
    state.dismantleMsg = `这是上次拆的（${when || "时间未记"}，${saved.engine === "model" ? "模型" : "规则"}）` +
      (stale ? "；素材提示词后来改过，这份是旧的。" : "") + "要重拆点「重新拆解」。";
    renderDismantle();
    return true;
  }

  /** 「重新拆解」：读素材现在的提示词强制走一次模型，而不是用粘贴框里那串。 */
  async function redoAssetDismantle() {
    const id = state.dismantleFrom;
    if (!id) return;
    let text = "";
    try {
      text = await ZH.libReadPrompt(state.lib.handle, id);
    } catch (error) {
      text = "";
    }
    if (!text.trim()) text = state.dismantleSource;
    if (!text.trim()) {
      state.dismantleMsg = "读不到这条素材的提示词，没法重拆。";
      renderDismantle();
      return;
    }
    el("dismantleText").value = text;
    await dismantleInto(text, id, "model");
  }

  /** 模型接入：设置浮层。key 明文存本浏览器，面板上写明。 */
  function activeProviderId() {
    return state.ai.provider || ZH.llmProviders()[0].id;
  }

  function aiEntry(id) {
    if (!state.ai.entries[id]) state.ai.entries[id] = {};
    return state.ai.entries[id];
  }

  function currentAi(providerId) {
    const provider = ZH.llmProvider(providerId || activeProviderId());
    const entry = state.ai.entries[provider.id] || {};
    return {
      provider,
      baseURL: String(entry.baseURL || provider.baseURL || "").trim(),
      apiKey: entry.apiKey || "",
      model: String(entry.model || provider.model || "").trim(),
    };
  }

  function aiReady(providerId) {
    const ai = currentAi(providerId);
    return Boolean(ai.baseURL && ai.apiKey && ai.model);
  }

  /** 设置页的分类导航。以后加模块就往这里加一项，右边换面板。 */
  const SETTINGS_SECTIONS = [{ id: "models", name: "模型" }, { id: "reverse", name: "反推图词" }];

  function renderSettingsNav() {
    const nav = el("settingsNav");
    nav.innerHTML = "";
    for (const section of SETTINGS_SECTIONS) {
      const button = document.createElement("button");
      button.className = "nav-item" + (section.id === state.settingsSection ? " active" : "");
      button.textContent = section.name;
      button.onclick = () => {
        state.settingsSection = section.id;
        renderSettings();
      };
      nav.appendChild(button);
    }
    el("modelsBody").hidden = state.settingsSection !== "models";
    el("reverseBody").hidden = state.settingsSection !== "reverse";
  }

  function renderSettings() {
    renderSettingsNav();
    if (state.settingsSection === "reverse") renderReverseModule();
    else renderModelsModule();
  }

  function isEmptyEntry(entry) {
    return !entry || (!entry.apiKey && !entry.baseURL && !entry.model);
  }

  /** 已添加的提供商 = 有条目的，或正在编辑的（刚点「添加」还没存）。 */
  function configuredProviders() {
    return ZH.llmProviders().filter((p) => state.ai.entries[p.id] || state.settingsEditing === p.id);
  }

  function makeField(labelText, value, attrs) {
    const label = document.createElement("label");
    label.className = "card-field";
    label.appendChild(document.createTextNode(labelText));
    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = value || "";
    for (const [name, attrValue] of Object.entries(attrs || {})) input.setAttribute(name, attrValue);
    label.appendChild(input);
    return { label, input };
  }

  function renderModelsModule() {
    const box = el("modelsBody");
    if (!box) return;
    box.innerHTML = "";
    const list = configuredProviders();
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "note";
      empty.textContent = "还没有配置任何提供商。点下面「＋ 添加提供商」选一家，填上 API Key 就行。";
      box.appendChild(empty);
    }
    for (const provider of list) box.appendChild(providerCard(provider));
    box.appendChild(addProviderCard());
  }

  function providerCard(provider) {
    const entry = state.ai.entries[provider.id] || {};
    const editing = state.settingsEditing === provider.id;
    const card = document.createElement("div");
    card.className = "card";

    const head = document.createElement("div");
    head.className = "card-head";
    const dot = document.createElement("span");
    dot.className = "dot" + (entry.apiKey && entry.model ? " on" : "");
    dot.title = entry.apiKey && entry.model ? "已配置" : "缺 API Key 或模型";
    head.appendChild(dot);

    const name = document.createElement("span");
    name.className = "card-name";
    name.textContent = provider.name;
    head.appendChild(name);

    const meta = document.createElement("span");
    meta.className = "card-meta";
    meta.textContent = entry.model || "未选模型";
    head.appendChild(meta);

    const ops = document.createElement("span");
    ops.className = "card-ops";
    const edit = document.createElement("button");
    edit.className = "ghost mini";
    edit.textContent = editing ? "收起" : "编辑";
    edit.onclick = () => {
      state.settingsEditing = editing ? null : provider.id;
      renderModelsModule();
    };
    ops.appendChild(edit);
    const remove = document.createElement("button");
    remove.className = "ghost mini";
    remove.textContent = "移除";
    remove.onclick = () => {
      delete state.ai.entries[provider.id];
      if (state.ai.provider === provider.id) state.ai.provider = "";
      if (state.settingsEditing === provider.id) state.settingsEditing = null;
      save();
      renderModelsModule();
      syncVision();
    };
    ops.appendChild(remove);
    head.appendChild(ops);
    card.appendChild(head);

    if (editing) card.appendChild(providerEditor(provider));
    return card;
  }

  function providerEditor(provider) {
    const entry = state.ai.entries[provider.id] || {};
    const box = document.createElement("div");
    box.className = "card-body";

    const hint = document.createElement("div");
    hint.className = "note";
    hint.textContent = provider.id === "custom"
      ? "填完整地址，例如 https://your-relay.example.com/v1。很多中转允许跨域，直连大厂多半不行。"
      : "只填 API Key 就能用，Base URL 一般不用改。key 明文存在这个浏览器里。";
    box.appendChild(hint);

    const keyField = document.createElement("label");
    keyField.className = "card-field";
    keyField.appendChild(document.createTextNode("API Key"));
    const keyRow = document.createElement("span");
    keyRow.className = "key-row";
    const keyInput = document.createElement("input");
    keyInput.type = "password";
    keyInput.autocomplete = "off";
    keyInput.spellcheck = false;
    keyInput.placeholder = "只填这一项";
    keyInput.value = entry.apiKey || "";
    keyRow.appendChild(keyInput);
    const eye = document.createElement("button");
    eye.className = "ghost mini";
    eye.type = "button";
    eye.textContent = "显示";
    eye.onclick = () => {
      const show = keyInput.type === "password";
      keyInput.type = show ? "text" : "password";
      eye.textContent = show ? "隐藏" : "显示";
    };
    keyRow.appendChild(eye);
    keyField.appendChild(keyRow);
    box.appendChild(keyField);

    const base = makeField("Base URL", entry.baseURL || provider.baseURL || "");
    box.appendChild(base.label);
    const model = makeField("模型", entry.model || provider.model || "");
    model.input.placeholder = "点「获取模型」挑一个，或手填 id";
    box.appendChild(model.label);
    // 拉到的清单放这里。不用 datalist：它会按输入框现有文字过滤，预填过模型就几乎选不到别的
    const modelPick = document.createElement("div");
    box.appendChild(modelPick);

    const note = document.createElement("div");
    note.className = "note";

    const ops = document.createElement("div");
    ops.className = "ops";
    const fetchButton = document.createElement("button");
    fetchButton.className = "ghost mini";
    fetchButton.textContent = "获取模型";
    fetchButton.onclick = () => fetchModelsFor(base.input.value.trim(), keyInput.value.trim(), note, modelPick, model.input);
    ops.appendChild(fetchButton);

    const saveButton = document.createElement("button");
    saveButton.className = "ghost mini";
    saveButton.textContent = "保存";
    saveButton.onclick = () => commitProvider(provider.id, keyInput.value, base.input.value, model.input.value);
    ops.appendChild(saveButton);

    const cancel = document.createElement("button");
    cancel.className = "ghost mini";
    cancel.textContent = "取消";
    cancel.onclick = () => {
      // 刚点「添加」还没填就取消的，别留一张空卡
      if (isEmptyEntry(state.ai.entries[provider.id])) delete state.ai.entries[provider.id];
      state.settingsEditing = null;
      save();
      renderModelsModule();
    };
    ops.appendChild(cancel);
    box.appendChild(ops);
    box.appendChild(note);
    return box;
  }

  function commitProvider(id, apiKey, baseURL, model) {
    const entry = aiEntry(id);
    const key = String(apiKey || "").trim();
    const base = String(baseURL || "").trim();
    const picked = String(model || "").trim();
    if (key) entry.apiKey = key; else delete entry.apiKey;
    if (base) entry.baseURL = base; else delete entry.baseURL;
    if (picked) entry.model = picked; else delete entry.model;
    if (isEmptyEntry(entry)) delete state.ai.entries[id];
    else state.ai.provider = id;
    state.settingsEditing = null;
    save();
    renderModelsModule();
    syncVision();
  }

  function addProviderCard() {
    const card = document.createElement("div");
    card.className = "card add-card";
    if (!state.settingsAdding) {
      const button = document.createElement("button");
      button.className = "ghost mini";
      button.textContent = "＋ 添加提供商";
      button.onclick = () => {
        state.settingsAdding = true;
        renderModelsModule();
      };
      card.appendChild(button);
      return card;
    }

    const configured = new Set(configuredProviders().map((p) => p.id));
    const picker = document.createElement("select");
    for (const provider of ZH.llmProviders()) {
      if (configured.has(provider.id)) continue;
      const option = document.createElement("option");
      option.value = provider.id;
      option.textContent = provider.name;
      picker.appendChild(option);
    }
    if (!picker.options.length) {
      const done = document.createElement("div");
      done.className = "note";
      done.textContent = "内置的提供商都已经添加过了。";
      card.appendChild(done);
      return card;
    }
    card.appendChild(picker);

    const confirm = document.createElement("button");
    confirm.className = "ghost mini";
    confirm.textContent = "添加";
    confirm.onclick = () => {
      const id = picker.value;
      if (!id) return;
      aiEntry(id);
      state.ai.provider = id;
      state.settingsEditing = id;
      state.settingsAdding = false;
      save();
      renderModelsModule();
    };
    card.appendChild(confirm);

    const cancel = document.createElement("button");
    cancel.className = "ghost mini";
    cancel.textContent = "取消";
    cancel.onclick = () => {
      state.settingsAdding = false;
      renderModelsModule();
    };
    card.appendChild(cancel);
    return card;
  }

  // ---- 反推图词：看图写词的另一个后端（ComfyUI）。只存配置，还没接到按钮上 ----

  function renderReverseModule() {
    const box = el("reverseBody");
    if (!box) return;
    box.innerHTML = "";
    const cfg = state.reverse;

    const card = document.createElement("div");
    card.className = "card";

    const head = document.createElement("div");
    head.className = "card-head";
    const dot = document.createElement("span");
    dot.className = "dot" + (cfg.enabled && cfg.url ? " on" : "");
    dot.title = cfg.enabled ? "已启用（功能还没接上）" : "未启用";
    head.appendChild(dot);

    const name = document.createElement("span");
    name.className = "card-name";
    name.textContent = "ComfyUI";
    head.appendChild(name);

    const meta = document.createElement("span");
    meta.className = "card-meta";
    meta.textContent = cfg.url || "同源（ComfyUI 自己的端口）";
    head.appendChild(meta);

    const ops = document.createElement("span");
    ops.className = "card-ops";
    const edit = document.createElement("button");
    edit.className = "ghost mini";
    edit.textContent = state.reverseEditing ? "收起" : "编辑";
    edit.onclick = () => {
      state.reverseEditing = !state.reverseEditing;
      renderReverseModule();
    };
    ops.appendChild(edit);
    head.appendChild(ops);
    card.appendChild(head);
    if (state.reverseEditing) card.appendChild(reverseEditor());
    box.appendChild(card);
    box.appendChild(reverseStatusLine());

    const hint = document.createElement("div");
    hint.className = "note";
    hint.textContent = "反推图词是看图写词的另一个后端：图和「模型」换成你自己的 ComfyUI。配好并启用后，素材详情的「读图写词」下拉里就能选它。";
    box.appendChild(hint);
  }

  /** 版本对不上就在这里明说：一行状态 + 一键归位，别让人对着存档猜跑的是哪版。 */
  function reverseStatusLine() {
    const box = document.createElement("div");
    if (state.reverseMigrated) {
      const migrated = document.createElement("div");
      migrated.className = "note";
      const version = (ZH.REVERSE_PRESET && ZH.REVERSE_PRESET.version) || "版";
      migrated.textContent = `老存档已升级到内置 ${version}` +
        (state.reverseBackup ? "，旧工作流备份在 localStorage['zh-prompt-web.reverse-backup']。" : "。");
      box.appendChild(migrated);
    }
    box.appendChild(reverseStatusRow());
    return box;
  }

  function reverseStatusRow() {
    const preset = ZH.REVERSE_PRESET;
    const version = (preset && preset.version) || "内置";
    const status = document.createElement("div");
    status.className = "note";
    let saved = null;
    try {
      saved = state.reverse.workflow ? JSON.parse(state.reverse.workflow) : null;
    } catch (error) {
      saved = null;
    }
    if (!state.reverse.workflow) {
      status.textContent = `还没配工作流：点「编辑」或直接「用内置 ${version}」。`;
      return status;
    }
    if (!saved) {
      status.textContent = `存档里的工作流不是合法 JSON，读图写词会直接被拒。点「用内置 ${version}」修回来。`;
    } else if (ZH.comfyIsBuiltin(saved, preset && preset.workflow)) {
      status.textContent = `内置 ${version} · 当前 ${version}（指纹 ${ZH.comfyHash(saved)}）`;
      return status;
    } else {
      status.textContent = `内置 ${version} · 当前是自定义工作流（指纹 ${ZH.comfyHash(saved)}）`;
    }
    const use = document.createElement("button");
    use.className = "ghost mini";
    use.textContent = `用内置 ${version}`;
    use.onclick = useBuiltinReverse;
    status.appendChild(document.createTextNode(" "));
    status.appendChild(use);
    return status;
  }

  /** 一步归位：换成内置那版，地址和启用状态保持不动。 */
  function useBuiltinReverse() {
    const preset = ZH.REVERSE_PRESET;
    if (!preset || !preset.workflow) return;
    state.reverse = {
      url: state.reverse.url,
      workflow: JSON.stringify(preset.workflow, null, 2),
      imageNode: preset.imageNode || "",
      textNode: preset.textNode || "",
      enabled: state.reverse.enabled,
      presetVersion: preset.version || "",
    };
    state.reverseEditing = false;
    save();
    renderReverseModule();
  }

  function reverseEditor() {
    const cfg = state.reverse;
    const box = document.createElement("div");
    box.className = "card-body";

    const hint = document.createElement("div");
    hint.className = "note";
    hint.textContent = "在 ComfyUI 里搭一条「加载图 → 反推 → 文本输出」的工作流，用「导出（API）」存成 JSON 再粘进来。";
    box.appendChild(hint);

    const url = makeField("地址", cfg.url || "");
    url.input.placeholder = "留空 = 同源（页面从 ComfyUI 的端口打开时）；否则填 http://127.0.0.1:8188";
    box.appendChild(url.label);

    const flowLabel = document.createElement("label");
    flowLabel.className = "card-field";
    flowLabel.appendChild(document.createTextNode("工作流 JSON（API 格式）"));
    const flow = document.createElement("textarea");
    flow.rows = 8;
    flow.spellcheck = false;
    flow.className = "reverse-workflow";
    flow.placeholder = '{ "3": { "class_type": "LoadImage", "inputs": { "image": "x.png" } }, … }';
    flow.value = cfg.workflow || "";
    flowLabel.appendChild(flow);
    box.appendChild(flowLabel);

    const note = document.createElement("div");
    note.className = "note";

    const pickRow = document.createElement("div");
    pickRow.className = "ops";
    const pick = document.createElement("button");
    pick.className = "ghost mini";
    pick.textContent = "从文件读";
    const file = document.createElement("input");
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    pick.onclick = () => file.click();
    file.onchange = async () => {
      const chosen = file.files && file.files[0];
      file.value = "";
      if (!chosen) return;
      try {
        flow.value = await chosen.text();
        note.textContent = `已读入 ${chosen.name}`;
      } catch (error) {
        note.textContent = `读文件失败：${(error && error.message) || error}`;
      }
    };
    pickRow.appendChild(pick);
    pickRow.appendChild(file);
    box.appendChild(pickRow);

    const ids = document.createElement("div");
    ids.className = "reverse-ids";
    const imageId = makeField("图片输入节点 id", cfg.imageNode || "");
    imageId.input.placeholder = "3";
    const textId = makeField("文本输出节点 id", cfg.textNode || "");
    textId.input.placeholder = "9";
    ids.appendChild(imageId.label);
    ids.appendChild(textId.label);
    box.appendChild(ids);

    const enabledLabel = document.createElement("label");
    enabledLabel.className = "inline";
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.checked = Boolean(cfg.enabled);
    enabledLabel.appendChild(enabled);
    enabledLabel.appendChild(document.createTextNode(" 启用（只记住这个意图，看图写词还是走 LLM）"));
    box.appendChild(enabledLabel);

    const ops = document.createElement("div");
    ops.className = "ops";
    const preset = ZH.REVERSE_PRESET;
    if (preset && preset.workflow) {
      const load = document.createElement("button");
      load.className = "ghost mini";
      load.textContent = `载入内置：${preset.name}`;
      load.onclick = () => {
        flow.value = JSON.stringify(preset.workflow, null, 2);
        imageId.input.value = preset.imageNode || "";
        textId.input.value = preset.textNode || "";
        note.textContent = `已载入内置工作流（${preset.name}），点「保存」生效`;
      };
      ops.appendChild(load);
    }
    const saveButton = document.createElement("button");
    saveButton.className = "ghost mini";
    saveButton.textContent = "保存";
    saveButton.onclick = () => commitReverse({
      url: url.input.value,
      workflow: flow.value,
      imageNode: imageId.input.value,
      textNode: textId.input.value,
      enabled: enabled.checked,
    }, note);
    const testButton = document.createElement("button");
    testButton.className = "ghost mini";
    testButton.textContent = "测试连通";
    testButton.onclick = () => testReverse(url.input, note);
    const cancel = document.createElement("button");
    cancel.className = "ghost mini";
    cancel.textContent = "取消";
    cancel.onclick = () => {
      state.reverseEditing = false;
      renderReverseModule();
    };
    ops.appendChild(saveButton);
    ops.appendChild(testButton);
    ops.appendChild(cancel);
    box.appendChild(ops);
    box.appendChild(note);
    return box;
  }

  /** 显式保存：校验全过才落盘，不然框里的半截 JSON 会进存档。 */
  function commitReverse(draft, note) {
    const checked = ZH.comfyReverseCheck(draft);
    if (checked.error) {
      note.textContent = checked.error;
      return;
    }
    state.reverse = {
      url: checked.url,
      workflow: String(draft.workflow || "").trim(),
      imageNode: checked.imageNode,
      textNode: checked.textNode,
      enabled: Boolean(draft.enabled),
      // 和内置一致就记版本号；改过就记 custom，别让它冒充 v7
      presetVersion: (ZH.REVERSE_PRESET && ZH.comfyIsBuiltin(checked.graph, ZH.REVERSE_PRESET.workflow))
        ? (ZH.REVERSE_PRESET.version || "")
        : "custom",
    };
    state.reverseEditing = false;
    save();
    renderReverseModule();
  }

  /** 连通检查：只显示这一次，不落盘——存下来会在 ComfyUI 关了之后误导人。 */
  async function testReverse(urlInput, note) {
    const base = String(urlInput.value || "").trim().replace(/\/+$/, "");
    const label = base || "同源（相对路径）";
    note.textContent = `正在连 ${label}…`;
    try {
      const response = await fetch(ZH.comfyStatsUrl(base));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const stats = await response.json();
      const version = stats?.system?.comfyui_version || "未知版本";
      const device = stats?.devices?.[0]?.name || "";
      note.textContent = `连上了：ComfyUI ${version}${device ? ` · ${device}` : ""}（${label}）`;
    } catch (error) {
      note.textContent =
        `连不上（${(error && error.message) || error}）。${label} 这个地址浏览器访问不了：` +
        `页面从 ComfyUI 的端口打开就把地址留空（同源）；否则得给 ComfyUI 加 --enable-cors-header "*" 或走中继。`;
      // 8188 是最常见的“直连必然被拒”的地址：给一个一键换到中继的出口
      if (/:8188$/.test(base)) {
        const relay = "http://127.0.0.1:8124";
        const use = document.createElement("button");
        use.className = "ghost mini";
        use.textContent = `改走中继 ${relay}`;
        use.onclick = () => {
          urlInput.value = relay;
          // 连上就把地址真正存下来：只填输入框不保存，读图写词那边仍在用旧地址
          Promise.resolve(testReverse(urlInput, note)).then(() => {
            if (!note.textContent.startsWith("连上了")) return;
            state.reverse.url = relay;
            save();
            syncAssetVision();
            note.textContent += "（地址已保存，读图写词会用它）";
          });
        };
        note.appendChild(document.createTextNode(" "));
        note.appendChild(use);
      }
    }
  }

  function openSettings() {
    state.ai.provider = activeProviderId();
    state.settingsEditing = null;
    state.settingsAdding = false;
    state.reverseEditing = false;
    el("settingsOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    renderSettings();
  }

  function closeSettings() {
    el("settingsOverlay").hidden = true;
    document.body.style.overflow = "";
  }

  async function fetchModelsFor(base, apiKey, noteEl, picker, modelInput) {
    if (!base) {
      noteEl.textContent = "先填 Base URL。";
      return;
    }
    const url = ZH.llmModelsUrl(base);
    noteEl.textContent = "正在向提供商要清单……";
    try {
      const response = await fetch(url, { headers: ZH.llmAuthHeaders(apiKey) });
      if (!response.ok) {
        // 401/403 不等于 key 错：很多家（如 MiniMax 的 M Plan 订阅 Key）根本不开放列模型
        noteEl.textContent = response.status === 401 || response.status === 403
          ? `${url} 返回 ${response.status}：这个 key 被拒，或者它没有列模型的权限。订阅类 key 常和按量 key 不通用；模型可以直接手填一个已知 id。`
          : `${url} 返回 ${response.status}。模型可以直接手填。`;
        return;
      }
      const models = ZH.llmParseModels(await response.json());
      picker.innerHTML = "";
      if (!models.length) {
        noteEl.textContent = "这家没有列出任何模型，手填一个 id。";
        return;
      }
      const select = document.createElement("select");
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = `从 ${models.length} 个里挑一个`;
      select.appendChild(placeholder);
      for (const id of models) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = id;
        select.appendChild(option);
      }
      // 当前填的值正好在清单里就先选上，省一次点击
      if (models.includes(modelInput.value.trim())) select.value = modelInput.value.trim();
      select.onchange = () => {
        if (!select.value) return;
        modelInput.value = select.value;
        noteEl.textContent = `选了 ${select.value}，点「保存」生效。`;
      };
      picker.appendChild(select);
      noteEl.textContent = `取到 ${models.length} 个模型，在下面的下拉里挑一个，再点保存。`;
    } catch (error) {
      noteEl.textContent =
        `连不上 ${url}：可能网络不通，也可能这家不允许浏览器直连（这是个本地 file:// 页面）。换一个允许跨域的中转地址试试；模型也可以先手填。`;
    }
  }

  /**
   * 把厂商的 HTTP 错误翻成人话，并且带上它自己说的那句——
   * 最有信息量的通常是厂商原文（「model does not support image input」这种）。
   */
  async function httpError(response, what) {
    let body = "";
    try {
      body = (await response.text()).trim();
    } catch (error) { /* 读不出就算了 */ }
    const clipped = body.length > 300 ? `${body.slice(0, 300)}…` : body;
    const hints = {
      400: "请求被拒。常见原因：这个模型不支持图像输入，或参数不被接受",
      401: "key 不被接受",
      403: "key 没有权限",
      404: "地址不对，检查 Base URL",
      413: "图片太大",
      422: "厂商拒收了这个请求。MiniMax 这类厂商在图片/内容审核不通过时也返回 422（错误码 1027）；先换一张普通照片，仍失败再怀疑模型是否支持图像输入",
      429: "额度用完或请求太频繁",
    };
    const hint = hints[response.status] || (response.status >= 500 ? "厂商服务端出错" : `${what}失败`);
    return new Error(`HTTP ${response.status} · ${hint}${clipped ? `｜${clipped}` : ""}`);
  }

  /** 看图写词：图片 → 模型 → 10 个槽位。它没有规则兜底，失败就是这一次什么都不产出。 */
  function syncVision() {
    const button = el("vision");
    if (!button) return;
    button.disabled = state.visionBusy;
    // 结果面板在槽位区下方，可能整个在视口外；按钮自己也得动一下，否则看着像没反应
    button.textContent = state.visionBusy ? "📷 识别中……" : "📷 看图写词";
    button.title = aiReady()
      ? "选图、粘贴或把图拖进来，让模型写出结构化提示词"
      : "先在「设置」里配好模型（要选支持图像输入的模型）";
  }

  /** 拆解结果是浮层里的，浮层一开就是可见，不用再滚。 */
  function visionReject(message) {
    state.dismantleMsg = message;
    openDismantle();
  }

  function startVision(file) {
    if (!file || state.visionBusy) return;
    if (!ZH.visionAccept().includes(file.type)) {
      visionReject(`只收 PNG / JPG / WebP，这张是 ${file.type || "未知类型"}。`);
      return;
    }
    if (file.size > ZH.visionMaxBytes()) {
      visionReject(`这张图 ${(file.size / 1048576).toFixed(1)}MB，超过 20MB 上限。`);
      return;
    }
    if (!aiReady()) {
      visionReject("还没配好模型。先在「设置」里加一家、填 API Key、选一个支持图像输入的模型。");
      return;
    }
    runVision(file);
  }

  /**
   * 图压好之后那一段：发请求、校验回来的 10 个键。
   * 工作台「看图写词」和素材详情「读图写词」两个入口共用。
   */
  async function askVisionSlots(shot, ai) {
    const dataURL = await ZH.visionBlobToDataURL(shot.blob);
    const response = await fetch(ZH.llmChatUrl(ai.baseURL), {
      method: "POST",
      headers: { ...ZH.llmAuthHeaders(ai.apiKey), "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ai.model,
        temperature: 0,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: ZH.visionPrompt() },
            { type: "image_url", image_url: { url: dataURL } },
          ],
        }],
      }),
    });
    if (!response.ok) throw await httpError(response, "识别");
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error(`模型没返回内容（返回体：${JSON.stringify(data).slice(0, 200)}）`);
    }
    const parsed = ZH.visionParseSlots(content);
    if (parsed.error) throw new Error(parsed.error);
    return parsed.slots;
  }

  /**
   * 素材详情的读图：一次调用换回五节报告 + 正向词。
   * 与 askVisionSlots 分开——工作台要 10 格填槽位，素材详情要可归档的报告。
   */
  async function askVisionReport(shot, ai, width, height) {
    const dataURL = await ZH.visionBlobToDataURL(shot.blob);
    const response = await fetch(ZH.llmChatUrl(ai.baseURL), {
      method: "POST",
      headers: { ...ZH.llmAuthHeaders(ai.apiKey), "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ai.model,
        temperature: 0,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: ZH.reportPrompt(width, height) },
            { type: "image_url", image_url: { url: dataURL } },
          ],
        }],
      }),
    });
    if (!response.ok) throw await httpError(response, "识别");
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error(`模型没返回内容（返回体：${JSON.stringify(data).slice(0, 200)}）`);
    }
    const parsed = ZH.reportParse(content);
    if (parsed.error) throw new Error(parsed.error);
    return parsed;
  }

  /**
   * 二次校验：同一张图 + 刚写出的正向词，让模型自己对照。
   * 结论仍然是模型自己说的，不是客观比对——只降概率，不保证。
   */
  async function askVisionRecheck(shot, ai, prompt) {
    const dataURL = await ZH.visionBlobToDataURL(shot.blob);
    const response = await fetch(ZH.llmChatUrl(ai.baseURL), {
      method: "POST",
      headers: { ...ZH.llmAuthHeaders(ai.apiKey), "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ai.model,
        temperature: 0,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: ZH.recheckPrompt(prompt) },
            { type: "image_url", image_url: { url: dataURL } },
          ],
        }],
      }),
    });
    if (!response.ok) throw await httpError(response, "复核");
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error(`模型没返回内容（返回体：${JSON.stringify(data).slice(0, 200)}）`);
    }
    const parsed = ZH.recheckParse(content);
    if (parsed.error) throw new Error(parsed.error);
    return parsed;
  }

  async function runVision(file) {
    const ai = currentAi();
    state.visionBusy = true;
    state.dismantleOpen = true;
    state.dismantleResult = null;
    state.dismantleFrom = "";
    state.dismantleMsg = `正在让 ${ai.provider.name} / ${ai.model} 看图……`;
    syncVision();
    openDismantle();
    try {
      const shot = await ZH.visionDownscale(file);
      const slots = await askVisionSlots(shot, ai);

      const stored = await libSaveShot(file, {
        name: file.name || "粘贴的图片",
        fileName: file.name || "image.png",
        thumb: await ZH.visionThumb(shot.blob),
        width: shot.width,
        height: shot.height,
      }, slots, ai);

      state.dismantleResult = { slots, unmatched: [], stats: { vision: 1, none: 0 } };
      state.dismantleUndo = null;
      const savedText = stored.id
        ? `已存入素材库（${stored.id}，共 ${state.lib.assets.length} 张）`
        : (stored.skipped || stored.error);
      state.dismantleMsg = `看图写出 ${Object.keys(slots).length} 格；${savedText}。确认后点「填入槽位」。`;
    } catch (error) {
      state.dismantleResult = null;
      state.dismantleMsg = `识别没成功（${(error && error.message) || "请求失败"}），什么都没写入。`;
    } finally {
      state.visionBusy = false;
      syncVision();
      renderDismantle();
    }
  }

  /** 拖拽和粘贴都落在整个窗口上：从截图工具里 Ctrl+V 过来，不该还要先点某个框。 */
  function bindFileDrop() {
    const overlay = el("dropOverlay");
    let depth = 0;
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    // 上传浮层开着时，图和文字都归它，别再抢去跑模型
    const busyWithUpload = () => !el("uploadOverlay").hidden;

    window.addEventListener("dragenter", (event) => {
      if (busyWithUpload() || !hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      overlay.hidden = false;
    });
    window.addEventListener("dragover", (event) => {
      if (busyWithUpload() || !hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    });
    window.addEventListener("dragleave", (event) => {
      if (busyWithUpload() || !hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) overlay.hidden = true;
    });
    window.addEventListener("drop", (event) => {
      if (busyWithUpload() || !hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      overlay.hidden = true;
      startVision(event.dataTransfer.files[0]);
    });
    document.addEventListener("paste", (event) => {
      if (busyWithUpload()) return;
      const files = Array.from(event.clipboardData?.files || []);
      if (!files.length) return; // 纯文字粘贴照常走，不拦
      event.preventDefault();
      // 不是白名单格式也给 startVision，让它当面拒绝——静默吞掉最难查
      startVision(files.find((file) => ZH.visionAccept().includes(file.type)) || files[0]);
    });
  }

  // ---- 素材库：磁盘真目录（File System Access），布局见 CONTEXT.md「素材」 ----

  function libNote(text) {
    el("libNote").innerHTML = "";
    if (!text) return;
    const span = document.createElement("span");
    span.textContent = text;
    el("libNote").appendChild(span);
  }

  function libSetNote(text, actionLabel, action) {
    libNote(text);
    if (!actionLabel) return;
    const button = document.createElement("button");
    button.className = "ghost mini";
    button.textContent = actionLabel;
    button.onclick = action;
    el("libNote").appendChild(button);
  }

  async function libRefresh() {
    const lib = state.lib;
    if (!lib.handle) {
      renderLibrary();
      return;
    }
    if (!(await ZH.libPermission(lib.handle, false))) {
      // 句柄存得住，权限存不住：浏览器默认只给「本次访问」，新开页面得再点一下。
      // 这条分支以前让人去点「换文件夹」重选目录，现在用存下的句柄直接要一次权限。
      lib.note = "素材库文件夹还记得，但浏览器把访问权限收回去了。点「恢复访问」重新授权；"
        + "弹窗里选「每次访问时都允许」，以后新开页面就自动读出来了。";
      renderLibrary();
      libSetNote(lib.note, "恢复访问", async () => {
        const granted = await ZH.libPermission(lib.handle, true).catch(() => false);
        if (granted) {
          lib.note = "";
          await libRefresh();
        } else {
          lib.note = "没拿到权限，素材库暂时读不出来。";
          renderLibrary();
        }
      });
      return;
    }
    try {
      lib.assets = await ZH.libList(lib.handle);
      lib.note = "";
    } catch (error) {
      lib.assets = [];
      lib.note = `读素材库失败：${(error && error.message) || error}`;
    }
    renderLibrary();
  }

  async function libPickFolder() {
    if (!ZH.libSupported()) {
      state.lib.note = "这个浏览器不支持选择文件夹（要 Chrome / Edge），素材库用不了。";
      renderLibrary();
      return;
    }
    try {
      state.lib.handle = await ZH.libPick();
      state.lib.assets = [];
      await libRefresh();
      await migrateOldShots();
    } catch (error) {
      if (error && error.name === "AbortError") return; // 用户按了取消
      state.lib.note = `选文件夹失败：${(error && error.message) || error}`;
      renderLibrary();
    }
  }

  function renderLibrary() {
    const lib = state.lib;
    const supported = ZH.libSupported();
    el("libPick").textContent = lib.handle ? "换文件夹" : "选文件夹";

    if (!supported) {
      libNote("这个浏览器不支持「选择文件夹」，素材库需要 Chrome / Edge，并且用 http:// 打开。");
    } else if (!lib.handle) {
      libNote("选一个文件夹当素材库，之后每张图写成一个子目录。");
    } else if (!lib.assets.length && !lib.note) {
      libNote("库是空的，还没有素材。");
    } else {
      libNote(lib.note || "");
    }

    const assets = ZH.libFilter(lib.assets, { query: lib.query, tags: lib.tags });
    const band = el("libTags");
    band.innerHTML = "";
    for (const [tag, count] of ZH.libTagCounts(lib.assets)) {
      const chip = document.createElement("button");
      chip.className = "tag-chip" + (lib.tags.includes(tag) ? " on" : "");
      chip.textContent = tag;
      const n = document.createElement("span");
      n.className = "n";
      n.textContent = String(count);
      chip.appendChild(n);
      chip.onclick = () => {
        const at = lib.tags.indexOf(tag);
        if (at >= 0) lib.tags.splice(at, 1);
        else lib.tags.push(tag);
        renderLibrary();
      };
      band.appendChild(chip);
    }

    const grid = el("libGrid");
    grid.innerHTML = "";
    for (const asset of assets) grid.appendChild(assetCard(asset));

    el("libFoot").textContent = lib.assets.length
      ? `已显示 ${assets.length} / ${lib.assets.length} 项`
      : "";
  }

  function assetCard(asset) {
    const meta = asset.metadata || {};
    const card = document.createElement("button");
    card.className = "asset-card";
    card.title = meta.title || asset.id;

    const thumb = document.createElement("div");
    thumb.className = "asset-thumb";
    if (asset.thumbUrl) {
      const img = document.createElement("img");
      img.src = asset.thumbUrl;
      img.alt = "";
      img.loading = "lazy";
      thumb.appendChild(img);
    }
    const ext = document.createElement("span");
    ext.className = "asset-ext";
    ext.textContent = meta.ext || "IMG";
    thumb.appendChild(ext);
    card.appendChild(thumb);

    const body = document.createElement("div");
    body.className = "asset-body";
    const name = document.createElement("div");
    name.className = "asset-name";
    name.textContent = meta.title || asset.id;
    body.appendChild(name);

    const sub = document.createElement("div");
    sub.className = "asset-sub";
    sub.textContent = `${meta.width || 0} × ${meta.height || 0} · ${meta.model || "—"}`;
    body.appendChild(sub);

    const tags = Array.isArray(meta.tags) ? meta.tags.slice(0, 3) : [];
    if (tags.length) {
      const row = document.createElement("div");
      row.className = "asset-tags";
      for (const tag of tags) {
        const span = document.createElement("span");
        span.textContent = tag;
        row.appendChild(span);
      }
      body.appendChild(row);
    }
    card.appendChild(body);
    card.onclick = () => openAsset(asset.id);
    return card;
  }

  async function openAsset(id) {
    const asset = state.lib.assets.find((item) => item.id === id);
    if (!asset) return;
    state.lib.active = asset;
    el("assetOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    renderAssetDetail();
    renderAssetBackend();
    assetNote(assetBackendHint());
    syncAssetVision();
    syncAssetRecheck();
    el("assetPrompt").value = "";
    syncAssetDismantle();
    try {
      el("assetPrompt").value = await ZH.libReadPrompt(state.lib.handle, id);
    } catch (error) {
      el("assetPrompt").value = "";
    }
    syncAssetDismantle();
    await loadAssetReport(id);
  }

  /** 报告框：没有报告就留空并说明一句，别让人以为是加载失败。 */
  async function loadAssetReport(id) {
    const box = el("assetReport");
    if (!box) return;
    let text = "";
    try {
      text = await ZH.libReadReport(state.lib.handle, id);
    } catch (error) {
      text = "";
    }
    box.value = text || "";
    box.placeholder = text ? "" : "这条素材还没有画面拆解报告。点「读图写词」让模型看着图生成。";
  }

  function closeAsset() {
    el("assetOverlay").hidden = true;
    document.body.style.overflow = "";
    state.lib.active = null;
  }

  // ---- 素材详情里的「拆解到槽位」：默认走模型，然后关掉详情换成拆解浮层 ----

  /** 素材没有提示词就置灰，别让人点了才知道没东西可拆。 */
  function syncAssetDismantle() {
    const button = el("assetDismantle");
    if (!button) return;
    const has = Boolean(el("assetPrompt").value.trim());
    button.disabled = state.dismantleBusy || !has;
    button.textContent = state.dismantleBusy ? "拆解中…" : "拆解到槽位";
    button.title = !has
      ? "这条素材还没有提示词"
      : "默认用模型拆（设置里那家提供商），没配好或失败退回规则；结果在拆解浮层里预览";
  }

  async function assetDismantleRun() {
    const asset = state.lib.active;
    if (!asset) return;
    const text = el("assetPrompt").value;
    if (!text.trim()) {
      assetNote("这条素材还没有提示词，没东西可拆。");
      return;
    }
    closeAsset();
    // 粘贴框空着才顺手放进去；里面有你自己打的字就一个字也不动
    if (!el("dismantleText").value.trim()) el("dismantleText").value = text;
    state.dismantleMsg = "正在读上次的拆解…";
    openDismantle();
    if (await showSavedDismantle(asset.id, text)) return;
    await dismantleInto(text, asset.id, "model");
  }

  function renderAssetDetail() {
    const asset = state.lib.active;
    if (!asset) return;
    const meta = asset.metadata || {};
    el("assetTitle").textContent = meta.title || asset.id;
    el("assetImg").src = asset.imageUrl || asset.thumbUrl || "";
    el("assetMeta").textContent =
      `${asset.id} · ${meta.width || 0}×${meta.height || 0} · ${meta.model || "—"}`.trim();

    const band = el("assetTags");
    band.innerHTML = "";
    const tags = Array.isArray(meta.tags) ? meta.tags : [];
    if (!tags.length) {
      const empty = document.createElement("span");
      empty.className = "note";
      empty.textContent = "还没有标签";
      band.appendChild(empty);
    }
    for (const tag of tags) {
      const chip = document.createElement("button");
      chip.className = "tag-chip on";
      chip.textContent = tag;
      const cross = document.createElement("span");
      cross.className = "n";
      cross.textContent = "×";
      chip.appendChild(cross);
      chip.title = `删掉标签「${tag}」`;
      chip.onclick = () => changeTags(tags.filter((item) => item !== tag));
      band.appendChild(chip);
    }
  }

  // ---- 素材详情里的读图写词：结果直接写回这条素材，不走工作台槽位 ----

  function assetNote(text) {
    el("assetNote").textContent = text || "";
  }

  /** ComfyUI 这条后端能不能用：启用 + 配置校验全过。 */
  function comfyReady() {
    return Boolean(state.reverse.enabled) && !ZH.comfyReverseCheck(state.reverse).error;
  }

  /** 这条素材真正会用的后端：记住的那个，失效就回退到设置里的当前提供商。 */
  function assetBackend() {
    const want = state.assetBackend;
    if (want === "comfyui" && comfyReady()) return "comfyui";
    if (want && want !== "comfyui" && state.ai.entries[want]) return want;
    return activeProviderId();
  }

  /** 记住的后端因为配置没了而失效时直说一句，别让人对着下拉猜。 */
  function assetBackendHint() {
    const want = state.assetBackend;
    const active = assetBackend();
    if (!want || want === active) return "";
    const fallback = ZH.llmProvider(active).name;
    return want === "comfyui"
      ? `ComfyUI 还没启用（设置 → 反推图词），这条改走 ${fallback}。`
      : `提供商 ${want} 已经移除，这条改走 ${fallback}。`;
  }

  function renderAssetBackend() {
    const select = el("assetBackend");
    select.innerHTML = "";
    for (const provider of ZH.llmProviders()) {
      if (!state.ai.entries[provider.id]) continue;
      const option = document.createElement("option");
      option.value = provider.id;
      option.textContent = provider.name;
      select.appendChild(option);
    }
    const comfy = document.createElement("option");
    comfy.value = "comfyui";
    comfy.textContent = comfyReady() ? "ComfyUI（本机）" : "ComfyUI（未配置）";
    comfy.disabled = !comfyReady();
    select.appendChild(comfy);
    const active = assetBackend();
    select.value = active;
    select.title = active === "comfyui"
      ? "跑设置里那条 ComfyUI 工作流"
      : "把图交给选中的 LLM 提供商";
  }

  function syncAssetVision() {
    const button = el("assetVision");
    if (!button) return;
    const active = assetBackend();
    // 报告路线只走 LLM：ComfyUI 后台产出的是 10 键 JSON，跟五节报告接不上。
    const comfy = active === "comfyui";
    const ready = !comfy && aiReady(active);
    button.disabled = state.assetBusy || comfy;
    button.textContent = state.assetBusy ? "识别中…" : "读图写词";
    button.title = comfy
      ? "这条入口出的是五节拆解报告，ComfyUI 后台只产 10 格 JSON，接不了。要用本机工作流出词请用工作台的「看图写词」"
      : !ready
        ? "先在「设置」里配好这家提供商（要选支持图像输入的模型）"
        : "让模型看这张图，写回五节拆解报告与正向提示词（旧提示词另存 prompt.prev.md）";
  }

  function syncAssetRecheck() {
    const button = el("assetRecheck");
    if (!button) return;
    const active = assetBackend();
    const comfy = active === "comfyui";
    const ready = !comfy && aiReady(active);
    button.disabled = state.assetBusy || comfy || !ready;
    button.textContent = "复核";
    button.title = comfy
      ? "复核要看图，走 LLM；ComfyUI 后台接不了"
      : !ready
        ? "先在「设置」里配好这家提供商（要选支持图像输入的模型）"
        : "让模型对照原图复核现有提示词，结果追加到报告第 6 节「二次校验」";
  }

  /**
   * ComfyUI 后端：上传图 → 把文件名填进图片节点 → 提交 → 轮询 /history → 取文本。
   * 只认「同样的 10 键 JSON」，吐标签串反推节点的就该去改工作流。
   *
   * shortcut: 素材详情改走五节报告后，这条路径暂时没有调用方（工作台看图写词只走 LLM）。
   * 留着是为了以后给 ComfyUI 加第二个文本输出节点时能直接接回来；确认不做就删掉。
   */
  async function runComfyReverse(file) {
    const cfg = ZH.comfyReverseCheck(state.reverse);
    if (cfg.error) throw new Error(cfg.error);

    const form = new FormData();
    form.append("image", file, ZH.libSafeName(file.name || "image.png"));
    const upload = await fetch(ZH.comfyUploadUrl(cfg.url), { method: "POST", body: form });
    if (!upload.ok) throw new Error(`上传图片失败（HTTP ${upload.status}）`);
    const uploaded = await upload.json();
    const name = uploaded.name || uploaded.filename || ZH.libSafeName(file.name || "image.png");

    const graph = JSON.parse(JSON.stringify(cfg.graph));
    const node = graph[cfg.imageNode];
    const field = ZH.comfyImageField(node);
    if (!field) throw new Error(`工作流的节点 ${cfg.imageNode} 里没有能填文件名的输入字段`);
    node.inputs[field] = name;

    const submit = await fetch(ZH.comfyPromptUrl(cfg.url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: graph }),
    });
    const queued = await submit.json();
    if (queued.error) throw new Error(`ComfyUI 拒绝了这条工作流：${JSON.stringify(queued.error).slice(0, 200)}`);

    const promptId = queued.prompt_id;
    // 实测：Qwen3VL 8B 冷启动跑一次约 110 秒（含加载模型），所以给 180 秒
    for (let i = 0; i < 360; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const history = await (await fetch(ZH.comfyHistoryUrl(cfg.url, promptId))).json();
      const run = history && history[promptId];
      if (!run) continue;
      const text = ZH.comfyOutputText(run.outputs, cfg.textNode);
      if (!text) continue;
      const parsed = ZH.visionParseSlots(text);
      if (parsed.error) throw new Error(`ComfyUI 的输出不是 10 键 JSON（${parsed.error}）`);
      return parsed.slots;
    }
    throw new Error("等待 ComfyUI 超时（180 秒）");
  }

  async function assetVision() {
    const asset = state.lib.active;
    if (!asset || state.assetBusy) return;
    const backend = assetBackend();
    if (backend === "comfyui") {
      assetNote("这条入口出的是五节拆解报告，ComfyUI 后台只产 10 格 JSON，接不了。要用本机工作流出词，请到工作台点「看图写词」。");
      return;
    }
    if (!aiReady(backend)) {
      assetNote("这家提供商还没配好。先在「设置」里填 API Key 并选一个支持图像输入的模型。");
      return;
    }
    const ai = currentAi(backend);
    const meta = asset.metadata || {};
    const origin = (meta.origin && meta.origin.file) || "";
    state.assetBusy = true;
    syncAssetVision();
    assetNote(`正在让 ${ai.provider.name} / ${ai.model} 看图……`);
    try {
      const picked = await ZH.libReadImage(state.lib.handle, asset.id, origin);
      if (!picked) throw new Error("这条素材的原图和缩略图都读不出来");
      const shot = await ZH.visionDownscale(picked.file);
      // 宽高传进提示词，画幅由事实决定，不指望模型自己判对
      const parsed = await askVisionReport(shot, ai, meta.width, meta.height);
      await ZH.libSetReport(state.lib.handle, asset.id, parsed.report, parsed.prompt, ai);

      await libRefresh();
      const tail = picked.fromThumb ? "（原图读不到，用的是缩略图）" : "";
      const lack = parsed.missing.length ? `，缺节：${parsed.missing.join("、")}` : "";
      const written = `已写回报告与正向词${lack}${tail}`;
      const fresh = state.lib.assets.find((item) => item.id === asset.id);
      if (fresh && state.lib.active && state.lib.active.id === asset.id) {
        state.lib.active = fresh;
        renderAssetDetail();
        el("assetPrompt").value = await ZH.libReadPrompt(state.lib.handle, asset.id);
        await loadAssetReport(asset.id);
        assetNote(written);
      } else {
        // 人把浮层关了，结果照样落地，写到素材库那行
        state.lib.note = `${asset.id} ${written}`;
        renderLibrary();
      }
    } catch (error) {
      const message = (error && error.message) || "请求失败";
      const cors = /Failed to fetch|NetworkError|Load failed/i.test(message)
        ? "：连不上这个地址，多半是浏览器 CORS 拦截——把地址改成 http://127.0.0.1:8124（中继）并保存"
        : "";
      assetNote(`识别没成功（${message}）${cors}，素材没改动。`);
    } finally {
      state.assetBusy = false;
      syncAssetVision();
      syncAssetRecheck();
    }
  }

  /** 复核：拿现有正向词回炉，对照原图找差异，结果追加到报告第 6 节。 */
  async function assetRecheck() {
    const asset = state.lib.active;
    if (!asset || state.assetBusy) return;
    const backend = assetBackend();
    if (backend === "comfyui") {
      assetNote("复核要看图，走的是 LLM；ComfyUI 后台接不了。");
      return;
    }
    if (!aiReady(backend)) {
      assetNote("这家提供商还没配好。先在「设置」里填 API Key 并选一个支持图像输入的模型。");
      return;
    }
    const current = el("assetPrompt").value.trim();
    if (!current) {
      assetNote("这条素材还没有正向提示词，先点「读图写词」生成一份再来复核。");
      return;
    }
    const ai = currentAi(backend);
    const meta = asset.metadata || {};
    const origin = (meta.origin && meta.origin.file) || "";
    state.assetBusy = true;
    syncAssetVision();
    syncAssetRecheck();
    assetNote(`正在让 ${ai.provider.name} / ${ai.model} 对照原图复核……`);
    try {
      const picked = await ZH.libReadImage(state.lib.handle, asset.id, origin);
      if (!picked) throw new Error("这条素材的原图和缩略图都读不出来");
      const shot = await ZH.visionDownscale(picked.file);
      const parsed = await askVisionRecheck(shot, ai, current);
      await ZH.libAppendRecheck(state.lib.handle, asset.id, parsed.recheck);
      await libRefresh();
      await loadAssetReport(asset.id);
      assetNote("复核完成，结果已追加到报告第 6 节「二次校验」。");
    } catch (error) {
      const message = (error && error.message) || "请求失败";
      const cors = /Failed to fetch|NetworkError|Load failed/i.test(message)
        ? "：连不上这个地址，多半是浏览器 CORS 拦截——把地址改成 http://127.0.0.1:8124（中继）并保存"
        : "";
      assetNote(`复核没成功（${message}）${cors}，素材没改动。`);
    } finally {
      state.assetBusy = false;
      syncAssetVision();
      syncAssetRecheck();
    }
  }

  async function changeTags(tags) {
    const asset = state.lib.active;
    if (!asset) return;
    try {
      asset.metadata = await ZH.libSetTags(state.lib.handle, asset.id, tags);
      renderAssetDetail();
      renderLibrary();
    } catch (error) {
      state.lib.note = `改标签失败：${(error && error.message) || error}`;
      renderLibrary();
    }
  }

  /** 旧 IndexedDB 里的素材：发现就给一次导入入口，导完清空旧库。 */
  async function migrateOldShots() {
    if (!state.lib.handle) return;
    const count = await ZH.visionCountShots();
    if (!count) return;
    libSetNote(`旧素材 ${count} 条还在浏览器里，导入素材库？`, `导入 ${count} 条`, async () => {
      const rows = await ZH.visionTakeShots();
      let done = 0;
      for (const row of rows) {
        try {
          await ZH.libSave(state.lib.handle, {
            name: row.name,
            fileName: row.name,
            blob: row.blob,
            thumb: await ZH.visionThumb(row.blob),
            width: row.width,
            height: row.height,
            slots: row.slots || {},
            provider: row.provider,
            model: row.model,
            createdAt: row.at,
          });
          done += 1;
        } catch (error) { /* 单条失败不挡后面 */ }
      }
      await libRefresh();
      libNote(`已导入 ${done} 条。`);
    });
  }

  /** 把这次的图存进磁盘素材库；没选库或没授权就跳过，并说明为什么。 */
  async function libSaveShot(file, shot, slots, ai) {
    const lib = state.lib;
    if (!lib.handle) {
      return { skipped: "还没选素材库文件夹，这张图没入库。" };
    }
    if (!(await ZH.libPermission(lib.handle, true))) {
      return { skipped: "素材库没有写入权限，这张图没入库。" };
    }
    try {
      const record = await ZH.libSave(lib.handle, {
        name: shot.name || file.name,
        fileName: shot.fileName || file.name,
        blob: file,
        thumb: shot.thumb,
        width: shot.width,
        height: shot.height,
        slots,
        provider: ai.provider.name,
        model: ai.model,
        createdAt: new Date().toISOString(),
      });
      await libRefresh();
      return record;
    } catch (error) {
      return { error: `入库失败：${(error && error.message) || error}` };
    }
  }

  // ---- 上传素材：本地选 / 拖 / 黏贴，原图直接入库，不过模型 ----

  function uploadNote(text) {
    el("uploadNote").textContent = text || "";
  }

  async function openUpload() {
    if (!ZH.libSupported()) {
      state.lib.note = "这个浏览器不支持选择文件夹（要 Chrome / Edge），上传没地方存。";
      renderLibrary();
      return;
    }
    // 刷新后已选过的库只剩「待授权」，借这次点击重新要一次，别一言不合又弹文件夹选择
    if (state.lib.handle) {
      const granted = await ZH.libPermission(state.lib.handle, true).catch(() => false);
      if (!granted) state.lib.handle = null;
    }
    if (!state.lib.handle) await libPickFolder(); // 先有库再收图
    if (!state.lib.handle) return;
    el("uploadOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    uploadNote("");
  }

  function closeUpload() {
    el("uploadOverlay").hidden = true;
    document.body.style.overflow = "";
    uploadNote("");
  }

  /** 一批图挨个入库；ZH.libSave 要读 lastId 再写，并发会撞同一个 ZP 编号，所以串行。 */
  async function uploadFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    if (state.uploadBusy) {
      uploadNote("上一批还在入库，等它写完再放。");
      return;
    }
    state.uploadBusy = true;
    const saved = [];
    const failed = [];
    try {
      for (const file of list) {
        const label = file.name || "粘贴的图片";
        if (!ZH.visionAccept().includes(file.type)) {
          failed.push(`${label} 不是 PNG/JPG/WebP`);
          continue;
        }
        if (file.size > ZH.visionMaxBytes()) {
          failed.push(`${label} 超过 20MB`);
          continue;
        }
        uploadNote(`正在入库 ${label}……`);
        try {
          const shot = await ZH.visionDownscale(file);
          const record = await libSaveShot(
            file,
            {
              name: label,
              fileName: file.name || "image.png",
              thumb: await ZH.visionThumb(shot.blob),
              width: shot.width,
              height: shot.height,
            },
            {},
            { provider: { name: "" }, model: "" },
          );
          if (record.id) saved.push(record.id);
          else failed.push(record.skipped || record.error);
        } catch (error) {
          failed.push(`${label}：${(error && error.message) || error}`);
        }
      }
    } finally {
      state.uploadBusy = false;
    }
    const done = saved.length ? `已入库 ${saved.length} 张（${saved.join("、")}）` : "";
    uploadNote([done, failed.length ? `没入库：${failed.join("；")}` : ""].filter(Boolean).join("。"));
  }

  function bindUpload() {
    const zone = el("uploadZone");
    el("libUpload").onclick = openUpload;
    el("uploadClose").onclick = closeUpload;
    el("uploadPick").onclick = () => el("uploadFile").click();
    el("uploadFile").onchange = (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = "";
      uploadFiles(files);
    };
    el("uploadOverlay").onclick = (event) => {
      if (event.target === el("uploadOverlay")) closeUpload();
    };
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.add("over");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove("over");
      uploadFiles(event.dataTransfer?.files);
    });
    document.addEventListener("paste", (event) => {
      if (el("uploadOverlay").hidden) return;
      const files = Array.from(event.clipboardData?.files || []);
      if (!files.length) return;
      event.preventDefault();
      uploadFiles(files);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !el("uploadOverlay").hidden) closeUpload();
    });
  }

  function bindResizer() {
    const bar = el("resizer");
    let dragging = false;
    bar.addEventListener("mousedown", (event) => {
      event.preventDefault();
      dragging = true;
      bar.classList.add("dragging");
      document.body.style.userSelect = "none";
    });
    window.addEventListener("mousemove", (event) => {
      if (!dragging) return;
      // 上限跟着窗口走，给左栏留 480px；否则大屏上拖到 560 就再也不动了
      const max = Math.max(320, window.innerWidth - 480);
      const width = Math.round(window.innerWidth - event.clientX - 26);
      state.libWidth = Math.max(160, Math.min(max, width));
      document.documentElement.style.setProperty("--lib-w", `${state.libWidth}px`);
    });
    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      bar.classList.remove("dragging");
      document.body.style.userSelect = "";
      save();
    });
  }

  /** 单格重抽：其余字段锁死，抽到的值落地成显式请求值。 */
  function rerollSlot(key) {
    const { resolved } = buildPrompt();
    const result = ZH.rerollSlot({
      preset: state.preset,
      scope: state.scope,
      requested: state.requested,
      resolved,
      slotKey: key,
    });
    state.requested = result.requested;
    // 重抽会换掉这些格子的内容，手工编辑的版本一并作废
    for (const slotKey of result.clearedSlots) delete state.slotOverrides[slotKey];
    renderFields();
    update();
  }

  function scopeRandomFields() {
    if (state.scope === G().RANDOM_SCOPES[2]) return ALL_FIELDS;
    if (state.scope === G().RANDOM_SCOPES[1]) return STANDARD_RANDOM_FIELDS;
    return LIGHT_RANDOM_FIELDS;
  }

  function randomize() {
    const fields = state.onlyModule ? MODULE_FIELD_GROUPS[state.onlyModule] : scopeRandomFields();
    for (const field of fields) setValue(field, RANDOM);
    state.seed = String(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
    el("seed").value = state.seed;
    renderFields();
    update();
  }

  function onlyEnableModule() {
    const keep = new Map(MODULE_FIELD_GROUPS[state.module].map((f) => [f, currentValue(f)]));
    for (const field of ALL_FIELDS) setValue(field, EMPTY);
    for (const [field, value] of keep) setValue(field, value);
    state.onlyModule = state.module;
    renderFields();
    update();
  }

  function clearStructured() {
    for (const field of ALL_FIELDS) setValue(field, EMPTY);
    state.onlyModule = null;
    state.slotOverrides = {};
    renderFields();
    update();
  }

  function clearAll() {
    clearStructured();
    state.free = "";
    update();
  }

  /**
   * 复制提示词。Clipboard API 在 file:// 下可能不存在或被拒，所以必须有 execCommand 兜底，
   * 而且按钮上的字只能反映真实结果——照抄成功但什么都没进剪贴板，比不提示更糟。
   */
  let copyTimer = null;
  async function copyPrompt() {
    const button = el("copy");
    const text = el("prompt").value;
    const say = (label) => {
      button.textContent = label;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { button.textContent = "复制"; }, 1400);
    };
    if (!text) {
      say("没有内容");
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        say("已复制");
        return;
      } catch (error) { /* 落到下面的兜底 */ }
    }
    try {
      const area = el("prompt");
      area.focus();
      area.select();
      say(document.execCommand("copy") ? "已复制" : "复制失败");
    } catch (error) {
      say("复制失败");
    }
  }

  // ---- 采样参数（无界面，只往变体里写默认值） ----

  /** 宽高跟着推荐尺寸走；变体里带进来的宽高不跟推荐尺寸一致，就不再自动改。 */
  function syncSize(size) {
    if (!state.sizeManual.width) state.params.width = size[0];
    if (!state.sizeManual.height) state.params.height = size[1];
  }

  // ---- 变体 ----

  function today() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  /** 只记相对预设的差异：跟随预设的、和预设一样的都不记。 */
  function diffFields(requested) {
    const base = ZH.T.presetValues[state.preset] || {};
    const out = {};
    for (const [field, value] of Object.entries(requested || {})) {
      if (value === FOLLOW) continue;
      if (base[field] === value) continue;
      out[field] = value;
    }
    return out;
  }

  function parseTags(text) {
    return String(text || "").split(/[,，、\s]+/).map((tag) => tag.trim()).filter(Boolean);
  }

  function uniqueName(base) {
    const taken = new Set(state.variants.map((variant) => variant.name));
    let candidate = base;
    let index = 2;
    while (taken.has(candidate)) candidate = `${base}-${index++}`;
    return candidate;
  }

  function defaultName() {
    return uniqueName(`variant-${String(state.variants.length + 1).padStart(2, "0")}`);
  }

  /** 变体 JSON：字段顺序照契约，另一个 agent 按这个读。 */
  function buildVariant(source) {
    const requested = source.requested || state.requested;
    const name = uniqueName((source.name || el("varName").value || "").trim() || defaultName());
    const label = (source.label || el("varLabel").value || "").trim() || name;
    const tags = source.tags || parseTags(el("varTags").value);
    return {
      name,
      label,
      created_at: today(),
      preset: state.preset,
      scope: state.scope,
      seed: state.seed,
      density: state.density,
      fields: diffFields(requested),
      prompt: source.prompt ?? el("prompt").value,
      params: {
        model: state.params.model,
        steps: state.params.steps,
        cfg: state.params.cfg,
        sampler: state.params.sampler,
        scheduler: state.params.scheduler,
        seed: state.params.seed,
        width: state.params.width,
        height: state.params.height,
      },
      tags,
    };
  }

  function upsertVariant(variant) {
    const index = state.variants.findIndex((item) => item.name === variant.name);
    if (index >= 0) state.variants[index] = variant;
    else state.variants.push(variant);
  }

  function variantNote(text) {
    el("variantNote").textContent = text || "";
  }

  function saveVariant() {
    const variant = buildVariant({ requested: state.requested, prompt: el("prompt").value });
    upsertVariant(variant);
    el("varName").value = "";
    renderVariants();
    variantNote(`已存为变体 ${variant.name}`);
    save();
  }

  function downloadVariant(variant) {
    const blob = new Blob([JSON.stringify(variant, null, 2)], { type: "application/json;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${variant.name}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** 载入变体：预设/范围/种子/密度/字段/采样参数一起回到文件里的状态。 */
  function loadVariant(variant) {
    const preset = G().PRESET_OPTIONS.includes(variant.preset) ? variant.preset : state.preset;
    const scope = G().RANDOM_SCOPES.includes(variant.scope) ? variant.scope : state.scope;
    const seed = variant.seed === undefined ? state.seed : String(variant.seed);
    const density = G().PROMPT_DENSITIES.includes(variant.density) ? variant.density : state.density;

    state.preset = preset;
    state.scope = scope;
    state.seed = seed;
    state.density = density;
    state.requested = { ...(variant.fields || {}) };
    state.slotOverrides = {};
    state.free = "";
    state.params = { ...DEFAULT_PARAMS, ...(variant.params || {}) };

    // 宽高跟推荐尺寸不一致的，视为手填过：之后不再被自动覆盖。
    const size = ZH.aspectSize(ZH.resolve(preset, scope, seed, state.requested), preset);
    state.sizeManual = {
      width: state.params.width !== size[0],
      height: state.params.height !== size[1],
    };

    el("preset").value = state.preset;
    el("density").value = state.density;
    el("scope").value = state.scope;
    el("seed").value = state.seed;
    renderFields();
    update();
  }

  function removeVariant(name) {
    state.variants = state.variants.filter((variant) => variant.name !== name);
    renderVariants();
    save();
  }

  function renderVariants() {
    const box = el("variantList");
    box.innerHTML = "";
    if (!state.variants.length) {
      const empty = document.createElement("div");
      empty.className = "note";
      empty.textContent = "还没有变体。";
      box.appendChild(empty);
      return;
    }
    for (const variant of state.variants) {
      const row = document.createElement("div");
      row.className = "variant";

      const title = document.createElement("div");
      title.className = "variant-title";
      title.textContent = variant.label || variant.name;
      row.appendChild(title);

      const meta = document.createElement("div");
      meta.className = "variant-meta";
      meta.textContent = `${variant.name} · seed ${variant.seed ?? ""}`;
      row.appendChild(meta);

      if (variant.tags && variant.tags.length) {
        const tags = document.createElement("div");
        tags.className = "variant-tags";
        tags.textContent = variant.tags.map((tag) => `#${tag}`).join(" ");
        row.appendChild(tags);
      }

      const ops = document.createElement("div");
      ops.className = "variant-ops";
      const add = (text, title2, handler) => {
        const button = document.createElement("button");
        button.className = "ghost mini";
        button.textContent = text;
        button.title = title2;
        button.onclick = handler;
        ops.appendChild(button);
      };
      add("载入", "把字段恢复成这个变体", () => {
        loadVariant(variant);
        variantNote(`已载入 ${variant.name}`);
      });
      add("导出", "下载 JSON（放到 zh-prompt-web/variants/）", () => downloadVariant(variant));
      add("删除", "从列表里去掉这个变体", () => removeVariant(variant.name));
      row.appendChild(ops);

      box.appendChild(row);
    }
  }

  function importVariant(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let variant;
      try {
        variant = JSON.parse(String(reader.result));
      } catch (error) {
        variantNote(`导入失败：不是合法的 JSON（${error.message}）`);
        return;
      }
      if (!variant || typeof variant !== "object" || !variant.fields || typeof variant.fields !== "object") {
        variantNote("导入失败：文件里没有 fields 字段。");
        return;
      }
      variant.name = (variant.name || defaultName()).trim();
      variant.label = variant.label || variant.name;
      variant.tags = Array.isArray(variant.tags) ? variant.tags : [];
      variant.params = { ...DEFAULT_PARAMS, ...(variant.params || {}) };
      upsertVariant(variant);
      renderVariants();
      loadVariant(variant);
      const stored = variant.prompt;
      const now = el("prompt").value;
      variantNote(stored && stored !== now
        ? `已导入 ${variant.name}；提示词与文件不同（槽位里的手改不随文件走）。`
        : `已导入 ${variant.name}`);
      save();
    };
    reader.readAsText(file, "utf-8");
  }

  function save() {
    try {
      localStorage.setItem("zh-prompt-web", JSON.stringify({
        preset: state.preset, density: state.density, scope: state.scope, seed: state.seed,
        free: state.free, join: state.join, module: state.module, requested: state.requested,
        onlyModule: state.onlyModule, slotOverrides: state.slotOverrides,
        showAll: state.showAll, params: state.params, sizeManual: state.sizeManual,
        variants: state.variants,
        libWidth: state.libWidth,
        // shortcut: 收藏只活在本浏览器的 localStorage 里，换机器不同步；要跨机就改成导出的 JSON
        slotFavs: state.slotFavs,
        // shortcut: API Key 明文存在这里，和浏览器里其它站点数据同级；要更安全就改成每次手填
        ai: state.ai,
        reverse: state.reverse,
        assetBackend: state.assetBackend,
      }));
    } catch (error) { /* 隐私模式下忽略 */ }
  }

  function restore() {
    try {
      const raw = localStorage.getItem("zh-prompt-web");
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function init() {
    const g = G();
    el("preset").innerHTML = g.PRESET_OPTIONS.map((p) => `<option>${p}</option>`).join("");
    el("density").innerHTML = g.PROMPT_DENSITIES.map((d) => `<option>${d}</option>`).join("");
    el("scope").innerHTML = g.RANDOM_SCOPES.map((s) => `<option>${s}</option>`).join("");
    el("join").innerHTML = g.PROMPT_JOIN_POSITIONS.map((s) => `<option>${s}</option>`).join("");

    const saved = restore();
    state.preset = saved?.preset ?? g.PRESET_OPTIONS[0];
    state.density = saved?.density ?? "标准";
    state.scope = saved?.scope ?? g.RANDOM_SCOPES[0];
    state.seed = saved?.seed ?? "0";
    state.free = saved?.free ?? "";
    state.join = saved?.join ?? g.PROMPT_JOIN_POSITIONS[0];
    state.module = saved?.module ?? "姿态动作";
    state.requested = saved?.requested ?? {};
    state.onlyModule = saved?.onlyModule ?? null;
    state.slotOverrides = saved?.slotOverrides ?? {};
    state.showAll = saved?.showAll ?? false;
    state.params = { ...DEFAULT_PARAMS, ...(saved?.params || {}) };
    state.sizeManual = { width: !!saved?.sizeManual?.width, height: !!saved?.sizeManual?.height };
    state.variants = Array.isArray(saved?.variants) ? saved.variants : [];
    state.libWidth = Number(saved?.libWidth) || 300;
    state.slotFavs = {};
    for (const [key, list] of Object.entries(saved?.slotFavs || {})) {
      if (Array.isArray(list)) {
        state.slotFavs[key] = list
          .filter((entry) => entry && typeof entry.text === "string")
          .slice(0, FAV_LIMIT);
      }
    }
    const savedReverse = saved?.reverse;
    if (savedReverse && typeof savedReverse === "object") {
      if (typeof savedReverse.url === "string" && savedReverse.url) state.reverse.url = savedReverse.url;
      if (typeof savedReverse.workflow === "string") state.reverse.workflow = savedReverse.workflow;
      if (typeof savedReverse.imageNode === "string") state.reverse.imageNode = savedReverse.imageNode;
      if (typeof savedReverse.textNode === "string") state.reverse.textNode = savedReverse.textNode;
      state.reverse.enabled = Boolean(savedReverse.enabled);
      state.reverse.presetVersion = typeof savedReverse.presetVersion === "string" ? savedReverse.presetVersion : "";
    }
    // 版本字段是后加的：老存档里没有它。这种快照十成是旧版内置工作流，一次性迁到内置版，
    // 旧工作流先备份到另一个 key——不静默吞掉人家的东西。
    if (state.reverse.workflow && !("presetVersion" in (savedReverse || {}))) {
      try {
        localStorage.setItem("zh-prompt-web.reverse-backup", state.reverse.workflow);
        state.reverseBackup = true;
      } catch (error) { /* 隐私模式下忽略 */ }
      state.reverse = {
        url: state.reverse.url,
        workflow: "",
        imageNode: "",
        textNode: "",
        enabled: state.reverse.enabled,
        presetVersion: "",
      };
      state.reverseMigrated = true;
    }
    // 头一次打开：把内置的反推工作流填好，ComfyUI 那条后端开箱可用
    const preset = ZH.REVERSE_PRESET;
    if (preset && preset.workflow && !state.reverse.workflow) {
      state.reverse = {
        url: state.reverse.url,
        workflow: JSON.stringify(preset.workflow, null, 2),
        imageNode: preset.imageNode || "",
        textNode: preset.textNode || "",
        enabled: state.reverseMigrated ? state.reverse.enabled : true,
        presetVersion: preset.version || "",
      };
    }

    state.ai = { provider: "", entries: {}, useModel: false };
    if (typeof saved?.assetBackend === "string") state.assetBackend = saved.assetBackend;
    const savedAi = saved?.ai;
    if (savedAi && typeof savedAi === "object") {
      if (typeof savedAi.provider === "string") state.ai.provider = savedAi.provider;
      state.ai.useModel = Boolean(savedAi.useModel);
      for (const [id, entry] of Object.entries(savedAi.entries || {})) {
        // 只认内置的 id：存档里可能残留空键或改名前的旧键
        if (!entry || typeof entry !== "object") continue;
        if (!ZH.llmProviders().some((provider) => provider.id === id)) continue;
        state.ai.entries[id] = entry;
      }
    }

    // 搬迁结果得马上落盘，否则刷新一次又回到老快照
    if (state.reverseMigrated) save();

    // 页面本身就是 ComfyUI 服务的（打包好的 html 放进它的静态目录）：地址留空走同源，
    // 相对路径不算跨域，CORS 这件事从根上不存在。用户显式填过地址就不动。
    const hadUrl = Boolean(savedReverse && typeof savedReverse.url === "string" && savedReverse.url);
    if (!hadUrl) {
      fetch("/system_stats", { cache: "no-store" })
        .then((response) => {
          if (!response.ok) return;
          state.reverse.url = "";
          state.reverse.enabled = true;
          save();
          renderReverseModule();
        })
        .catch(() => { /* 不是同源，保持默认地址 */ });
    }

    el("preset").value = state.preset;
    el("density").value = state.density;
    el("scope").value = state.scope;
    el("seed").value = state.seed;
    el("join").value = state.join;
    el("showAll").checked = state.showAll;

    el("preset").onchange = (e) => { state.preset = e.target.value; update(); };
    el("density").onchange = (e) => { state.density = e.target.value; update(); };
    el("scope").onchange = (e) => { state.scope = e.target.value; update(); };
    el("seed").onchange = (e) => { state.seed = e.target.value.trim() || "0"; update(); };
    el("join").onchange = (e) => { state.join = e.target.value; update(); };
    el("showAll").onchange = (e) => { state.showAll = e.target.checked; renderFields(); update(); };
    el("reroll").onclick = () => {
      state.seed = String(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
      el("seed").value = state.seed;
      update();
    };
    el("randomize").onclick = randomize;
    el("onlyModule").onclick = onlyEnableModule;
    el("clearStructured").onclick = clearStructured;
    el("clearAll").onclick = clearAll;
    el("copy").onclick = copyPrompt;
    el("saveVariant").onclick = saveVariant;
    el("importVariant").onclick = () => el("varFile").click();
    el("varFile").onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) importVariant(file);
    };

    el("dismantleToggle").onclick = toggleDismantle;
    el("dismantleClose").onclick = toggleDismantle;
    el("dismantleRun").onclick = runDismantle;
    el("dismantleRedo").onclick = redoAssetDismantle;
    el("dismantleFill").onclick = fillDismantle;
    el("dismantleUndo").onclick = undoDismantle;
    el("dismantleUseModel").onchange = (e) => {
      state.ai.useModel = e.target.checked;
      save();
      state.dismantleMsg = e.target.checked
        ? "拆解会先问模型，模型失败自动退回规则。"
        : "拆解只用规则，不联网。";
      renderDismantle();
    };

    el("settings").onclick = openSettings;
    el("settingsClose").onclick = closeSettings;
    el("vision").onclick = () => el("visionFile").click();
    el("visionFile").onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) startVision(file);
    };
    bindFileDrop();
    bindUpload();
    el("settingsOverlay").onclick = (e) => {
      if (e.target === el("settingsOverlay")) closeSettings();
    };
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!el("settingsOverlay").hidden) closeSettings();
      else if (!el("dismantleOverlay").hidden) closeDismantle();
    });

    renderFields();
    renderVariants();
    update();
    renderDismantle();

    // 素材库：宽度、句柄、列表
    document.documentElement.style.setProperty("--lib-w", `${state.libWidth || 300}px`);
    bindResizer();
    el("libPick").onclick = libPickFolder;
    el("libSearch").addEventListener("input", (event) => {
      state.lib.query = event.target.value;
      renderLibrary();
    });
    el("assetDismantle").onclick = assetDismantleRun;
    el("assetClose").onclick = closeAsset;
    el("assetVision").onclick = assetVision;
    el("assetRecheck").onclick = assetRecheck;
    el("assetBackend").onchange = (event) => {
      state.assetBackend = event.target.value;
      save();
      renderAssetBackend();
      syncAssetVision();
    };
    el("assetOverlay").onclick = (event) => {
      if (event.target === el("assetOverlay")) closeAsset();
    };
    el("dismantleOverlay").onclick = (event) => {
      if (event.target === el("dismantleOverlay")) closeDismantle();
    };
    el("assetCopy").onclick = () => {
      const text = el("assetPrompt").value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    };
    el("assetCopyReport").onclick = () => {
      const text = el("assetReport").value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    };
    el("assetTagInput").onkeydown = (event) => {
      if (event.key !== "Enter") return;
      const value = event.target.value.trim();
      event.target.value = "";
      if (!value) return;
      const current = (state.lib.active && state.lib.active.metadata && state.lib.active.metadata.tags) || [];
      if (current.includes(value)) return;
      changeTags(current.concat([value]));
    };
    renderLibrary();
    ZH.libRestore().then(async (handle) => {
      if (!handle) return;
      state.lib.handle = handle;
      await libRefresh();
      if (state.lib.handle) await migrateOldShots();
    });
  }

  ZH.initUI = init;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
