/**
 * 结构化槽位：把组句结果按字段组切成格子，每格可编辑、可单独重抽。
 *
 * 重抽复用插件的 resolve：其余字段全部锁死 → 目标字段组重新抽取 →
 * 抽到的值落地成显式请求值（左栏同步显示，插件节点也认，输出仍然逐字一致）。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});
  const G = () => ZH.T.globals;

  /**
   * 槽位 → 字段组。
   * deps 是连带重抽：插件自带的两条兼容规则（姿态定景别、场景定光线），
   * 靠 resolve 里的 bundle 筛选自动生效，网页这边只要把两格一起标成随机。
   *
   * shortcut: 画面基础换主题后不连带重抽姿态与场景（插件也只有这两条硬规则），
   * 要整体换风格就用顶部的「随机组合」。
   */
  function slotDefinitions() {
    const g = G();
    return [
      { key: "画面基础", fields: ["画面比例", "成像媒介", "写真大类", "写真主题"], deps: [] },
      { key: "人物身份", fields: g.IDENTITY_FIELDS.slice(), deps: [] },
      { key: "人物细节", fields: g.PERSON_DETAIL_OUTPUT_FIELDS.slice(), deps: [] },
      { key: "体型", fields: g.BODY_OUTPUT_FIELDS.slice(), deps: [] },
      { key: "发型", fields: g.HAIR_OUTPUT_FIELDS.slice(), deps: [] },
      { key: "服装", fields: g.CLOTHING_OUTPUT_FIELDS.slice(), deps: [] },
      { key: "姿态", fields: g.POSE_OUTPUT_FIELDS.slice(), deps: ["摄影"] },
      { key: "场景", fields: g.SCENE_GROUP_FIELDS.slice(), deps: ["视觉表现"] },
      { key: "视觉表现", fields: g.VISUAL_OUTPUT_FIELDS.slice(), deps: [] },
      { key: "摄影", fields: g.CAMERA_OUTPUT_FIELDS.slice(), deps: [] },
    ];
  }

  /**
   * 这一格重抽时要动哪些字段（含连带重抽的格子）。
   * own 是本格自己的字段，fields 是加上依赖格之后的全部字段。
   * 空白画布下的单字段格没有定义，自己就是 own。
   */
  function targetFields(slotKey) {
    const slots = slotDefinitions();
    const slot = slots.find((s) => s.key === slotKey);
    if (!slot) return { own: [slotKey], fields: [slotKey], deps: [] };
    const fields = new Set(slot.fields);
    const deps = slot.deps.slice();
    for (const dep of deps) {
      const depSlot = slots.find((s) => s.key === dep);
      if (depSlot) depSlot.fields.forEach((field) => fields.add(field));
    }
    return { own: slot.fields.slice(), fields: [...fields], deps };
  }

  /**
   * 重抽一格。返回新的请求表，以及被这次重抽作废的手工编辑。
   */
  ZH.rerollSlot = function (options) {
    const { preset, scope, requested, resolved, slotKey } = options;
    const g = G();
    const { own, fields, deps } = targetFields(slotKey);
    const target = new Set(fields);

    // 其余字段锁死：原本随机的锁成当前值（否则会被新种子带着漂），
    // 原本跟随预设或已锁定的照原样传。
    const req = {};
    for (const field of g.FIELD_ORDER) {
      if (target.has(field)) {
        req[field] = g.RANDOM_CHOICE;
        continue;
      }
      const original = Object.prototype.hasOwnProperty.call(requested, field)
        ? requested[field]
        : g.FOLLOW_PRESET;
      if (original !== g.RANDOM_CHOICE) {
        req[field] = original;
        continue;
      }
      const value = resolved[field];
      req[field] = value === undefined ? original : value;
    }

    // 预设专属池子小（姿态 3~5 组、服装 3~4 个配方），换个种子可能又抽回原来那组，
    // 点一次「随机」没变化最让人火大，所以多试几次，直到这一格真的变了。
    // 只比 own：依赖格（姿态→摄影、场景→视觉）变了不算本格成功，否则会出现
    // 「点姿态、只有摄影变」的怪现象。
    let res = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const seed = String(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER));
      const candidate = ZH.resolve(preset, scope, seed, req);
      res = candidate;
      const changed = own.some((field) => candidate[field] !== resolved[field]);
      if (changed) break;
    }
    const next = { ...requested };
    for (const field of target) {
      const value = res[field];
      if (value === undefined) continue;
      if (value === g.EMPTY_CHOICE) {
        // 换结构后用不到的字段回到「跟随预设」，但别抹掉用户显式选的「不使用」
        next[field] = next[field] === g.EMPTY_CHOICE ? g.EMPTY_CHOICE : g.FOLLOW_PRESET;
      } else if ((g.FIELD_OPTIONS[field] || []).includes(value)) {
        next[field] = value;
      }
    }
    return { requested: next, clearedSlots: [slotKey, ...deps] };
  };

  /** 这一格重抽时会连带换掉哪几格。 */
  ZH.slotDeps = function (slotKey) {
    const slot = slotDefinitions().find((s) => s.key === slotKey);
    return slot ? slot.deps : [];
  };

  /** 字段 → 所属槽位。拆解器靠它把命中的措辞反查到格子上。 */
  ZH.fieldSlotMap = function () {
    const map = {};
    for (const slot of slotDefinitions()) {
      for (const field of slot.fields) map[field] = slot.key;
    }
    return map;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
