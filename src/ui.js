/**
 * 网页版 UI：核心字段视图 + 采样参数 + 变体工作台。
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

  // 采样参数：模型可以手输，下拉只是给几个常见 checkpoint 提个醒。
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
  const SAMPLER_OPTIONS = [
    "euler", "euler_ancestral", "heun", "dpmpp_2s", "dpmpp_2m", "dpmpp_sde",
    "dpmpp_2s_ancestral", "dpmpp_2m_sde", "dpmpp_3m_sde", "lms", "ddim", "uni_pc", "random_normal",
  ];
  const SCHEDULER_OPTIONS = [
    "normal", "karras", "exponential", "sgm_uniform", "simple", "ddim_uniform", "beta", "linear_quadratic", "kl_optimal",
  ];
  const MODEL_OPTIONS = [
    "Z-image_🔥NSFW🔥_v2_fp8.safetensors",
    "Z-image_🔥NSFW🔥_v2_fp16.safetensors",
    "z-image-turbo_fp8.safetensors",
  ];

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

  function buildPrompt(useOverrides = true) {
    const resolved = ZH.resolve(state.preset, state.scope, state.seed, { ...state.requested });
    const { parts, template } = ZH.composeParts(resolved, state.density);
    const structured = ZH.assemble(parts, template, useOverrides ? state.slotOverrides : null);
    const prompt = ZH.joinPrompt(state.free, structured, state.join);
    const size = ZH.aspectSize(resolved, state.preset);
    return { prompt, size, parts, resolved };
  }

  function update(options) {
    const rerender = !options || options.slots !== false;
    const { prompt, size, parts } = buildPrompt();
    el("prompt").value = prompt;
    el("size").textContent = `推荐尺寸 ${size[0]} × ${size[1]}`;
    syncSize(size);
    syncParams();
    if (rerender) renderSlots(parts);
    save();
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

  function batch() {
    const count = Math.max(1, parseInt(el("batchCount").value, 10) || 1);
    const bundles = G().POSE_BUNDLES || [];
    const savedRequested = { ...state.requested };
    const out = el("batchOut");
    out.innerHTML = "";
    for (let i = 0; i < count; i++) {
      const bundle = bundles[i % bundles.length];
      // 其余字段全部回预设，保证是「同一个人同一个场景」；动作逐条枚举动作链，
      // 不用随机抽——预设和主题分类的动作链池只有三四条，相邻种子容易撞车。
      for (const field of ALL_FIELDS) setValue(field, FOLLOW);
      for (const [field, value] of Object.entries(bundle)) {
        if (field === "id" || field === "label" || field === "tags") continue;
        setValue(field, value);
      }
      // 批量走的是「锁人物换动作」，不吃槽位里的手工编辑
      const { prompt } = buildPrompt(false);
      const requested = { ...state.requested };
      const item = document.createElement("div");
      item.className = "item";
      const title = document.createElement("b");
      title.textContent = `${i + 1} · ${bundle.label}`;
      item.appendChild(title);
      const pre = document.createElement("pre");
      pre.textContent = prompt;
      item.appendChild(pre);
      const stage = document.createElement("button");
      stage.className = "ghost mini";
      stage.textContent = "存为变体";
      stage.onclick = () => stageVariant({ requested, prompt, label: bundle.label, tags: bundle.tags || [] });
      item.appendChild(stage);
      out.appendChild(item);
    }
    state.requested = savedRequested;
    renderFields();
    update();
  }

  async function compareWithComfy() {
    const box = el("vsComfyOut");
    box.textContent = "调用本机 ComfyUI…";
    const resolved = ZH.resolve(state.preset, state.scope, state.seed, { ...state.requested });
    const inputs = {
      预设: state.preset,
      提示词密度: state.density,
      随机范围: state.scope,
      随机种子: Number(state.seed) || 0,
      自由提示词: state.free,
      拼接位置: state.join,
    };
    for (const field of ALL_FIELDS) {
      const value = state.requested[field];
      inputs[field] = value ?? FOLLOW;
    }
    const graph = {
      1: { class_type: "VividMuse_ZImageChinesePromptBuilder", inputs },
      2: { class_type: "SaveText", inputs: { text: ["1", 0], filename_prefix: "web_compare", format: "txt" } },
    };
    try {
      const response = await fetch("http://127.0.0.1:8188/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: graph }),
      });
      const payload = await response.json();
      if (payload.error) throw new Error(JSON.stringify(payload.error));
      const promptId = payload.prompt_id;
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const history = await (await fetch(`http://127.0.0.1:8188/history/${promptId}`)).json();
        if (history[promptId]) {
          const text = history[promptId].outputs?.["2"]?.text?.[0] ?? "";
          const same = text === el("prompt").value;
          box.textContent = same ? "与本机 ComfyUI 输出完全一致 ✓" : "与本机 ComfyUI 输出不同（见控制台）";
          if (!same) console.log("web:", el("prompt").value, "\ncomfy:", text);
          return;
        }
      }
      box.textContent = "等待 ComfyUI 超时";
    } catch (error) {
      box.textContent = `调用失败：${error.message}\n若浏览器报 CORS，需用 --enable-cors-header "*" 启动 ComfyUI。`;
    }
  }

  // ---- 采样参数 ----

  /** 输入框正在打字就别回写，免得光标乱跳。 */
  function setInput(input, value) {
    if (!input || document.activeElement === input) return;
    const text = String(value);
    if (input.value !== text) input.value = text;
  }

  /** 宽高默认跟着推荐尺寸走；用户手填过就不再自动改。 */
  function syncSize(size) {
    if (!state.sizeManual.width) state.params.width = size[0];
    if (!state.sizeManual.height) state.params.height = size[1];
    setInput(el("paramWidth"), state.params.width);
    setInput(el("paramHeight"), state.params.height);
  }

  function syncParams() {
    setInput(el("paramModel"), state.params.model);
    setInput(el("paramSteps"), state.params.steps);
    setInput(el("paramCfg"), state.params.cfg);
    setInput(el("paramSampler"), state.params.sampler);
    setInput(el("paramScheduler"), state.params.scheduler);
    setInput(el("paramSeed"), state.params.seed);
  }

  function bindParams() {
    el("paramModel").oninput = (e) => { state.params.model = e.target.value.trim() || DEFAULT_PARAMS.model; save(); };
    el("paramSteps").oninput = (e) => { state.params.steps = parseInt(e.target.value, 10) || DEFAULT_PARAMS.steps; save(); };
    el("paramCfg").oninput = (e) => {
      const value = parseFloat(e.target.value);
      state.params.cfg = Number.isFinite(value) ? value : DEFAULT_PARAMS.cfg;
      save();
    };
    el("paramSampler").onchange = (e) => { state.params.sampler = e.target.value; save(); };
    el("paramScheduler").onchange = (e) => { state.params.scheduler = e.target.value; save(); };
    el("paramSeed").oninput = (e) => { state.params.seed = parseInt(e.target.value, 10) || 0; save(); };
    el("paramWidth").oninput = (e) => {
      state.params.width = parseInt(e.target.value, 10) || 0;
      state.sizeManual.width = true;
      save();
    };
    el("paramHeight").oninput = (e) => {
      state.params.height = parseInt(e.target.value, 10) || 0;
      state.sizeManual.height = true;
      save();
    };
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

  /** 批量结果先「装填」到变体表单，补个名字再确认，免得十个变体同名。 */
  function stageVariant(source) {
    state.pending = source;
    el("varLabel").value = source.label || "";
    el("varTags").value = (source.tags || []).join(", ");
    el("varName").focus();
    variantNote(`已装填「${source.label || ""}」，补个名字再点「存为变体」。`);
  }

  function saveVariant() {
    const source = state.pending || { requested: state.requested, prompt: el("prompt").value };
    const variant = buildVariant(source);
    upsertVariant(variant);
    state.pending = null;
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
      meta.textContent = `${variant.name} · ${variant.params?.model || ""} · seed ${variant.params?.seed ?? ""}`;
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
      add("载入", "把字段和采样参数恢复成这个变体", () => {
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
    el("paramSampler").innerHTML = SAMPLER_OPTIONS.map((s) => `<option>${s}</option>`).join("");
    el("paramScheduler").innerHTML = SCHEDULER_OPTIONS.map((s) => `<option>${s}</option>`).join("");
    const modelList = el("modelList");
    for (const model of MODEL_OPTIONS) {
      const option = document.createElement("option");
      option.value = model;
      modelList.appendChild(option);
    }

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
    el("batch").onclick = batch;
    el("vsComfy").onclick = compareWithComfy;
    el("copy").onclick = () => {
      navigator.clipboard.writeText(el("prompt").value);
      el("copy").textContent = "已复制";
      setTimeout(() => { el("copy").textContent = "复制"; }, 1200);
    };
    el("download").onclick = () => {
      const blob = new Blob([el("prompt").value], { type: "text/plain;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "zh_prompt.txt";
      link.click();
      URL.revokeObjectURL(link.href);
    };
    el("saveVariant").onclick = saveVariant;
    el("importVariant").onclick = () => el("varFile").click();
    el("varFile").onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) importVariant(file);
    };

    bindParams();
    renderFields();
    renderVariants();
    update();
  }

  ZH.initUI = init;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
