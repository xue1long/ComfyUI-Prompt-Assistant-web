/**
 * 提示词拆解：把一段自由中文提示词分回 10 个结构化槽位。
 *
 * 纯离线、纯字符串，不联网也不猜语义。四层判定，先强后弱：
 *   1. 反模板 —— 句首「字段名 + 为/呈/位于」直接认字段（compose 自己就产这种句式）
 *   2. 词库命中 —— 命中某条措辞的完整原文，按它所属字段归槽
 *   3. 字段名 —— 字段名出现在句子里任意位置
 *   4. 关键词 —— 高频名词兜底，救「服装」这种词库里没有的整段自写文本
 * 四层都不中的进 unmatched 交给用户手动指派，绝不硬塞。
 *
 * shortcut: 没有同义词和模糊匹配，词库外的自由文本大约只能自动归位 25~40%；
 * 要更高精度只能上模型，那时把 classify 换成一次 HTTP 调用即可，其余不用动。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});
  const G = () => ZH.T.globals;

  /** 槽位顺序 = 组句顺序（src/compose.js FRAGMENT_KEYS）。 */
  const SLOT_ORDER = ["画面基础", "人物身份", "人物细节", "体型", "发型", "服装", "姿态", "场景", "视觉表现", "摄影"];

  /** 句首「名字 + 这些动词」才算反模板，避免「场景在」之外的误判。 */
  const PREFIX_VERBS = ["为", "是", "呈", "位于", "采用", "在"];

  /** 不是字段名、但常出现在句首的词。 */
  const ALIASES = {
    场景: "场景", 环境: "场景", 场地: "场景",
    人物: "姿态", 动作: "姿态", 表情: "姿态",
    穿搭: "服装", 穿着: "服装", 衣着: "服装",
    光线: "视觉表现", 光影: "视觉表现", 色调: "视觉表现", 配色: "视觉表现",
    构图: "摄影", 镜头: "摄影", 摄影: "摄影",
    画幅: "画面基础",
    发型: "发型", 妆容: "人物细节",
  };

  /**
   * 最后一层兜底：每槽 8~14 个高频词。
   * 这张表只救「整格空掉」，不做同义词扩展、不做词形还原。
   */
  const KEYWORDS = {
    画面基础: ["写真", "胶片", "数码", "竖幅", "横幅", "纪实", "商业", "画幅", "横构图", "竖构图"],
    人物身份: ["岁", "东亚", "女性", "男性", "少女", "中年", "混血", "成年", "青年"],
    人物细节: ["妆容", "眼型", "瞳色", "肤色", "肤质", "脸型", "唇", "眉", "鼻", "睫毛", "双眼皮", "眼睑", "皮肤", "眼瞳", "妆"],
    体型: ["身形", "身量", "线条", "曲线", "肩颈", "腰", "腿", "匀称", "体态"],
    发型: ["刘海", "发丝", "卷发", "长发", "短发", "披散", "发髻", "马尾", "发色", "头发"],
    服装: ["衬衫", "裙", "裤", "内衣", "内裤", "外套", "夹克", "大衣", "帽", "丝袜", "背心", "泳装", "鞋", "蕾丝", "面料", "褶皱"],
    姿态: ["站", "坐", "卧", "跪", "回眸", "视线", "微笑", "表情", "手势", "屈膝", "侧身", "倚靠", "俯身", "抱", "手", "倾", "转"],
    场景: ["室内", "室外", "庭院", "街", "卧室", "客厅", "餐厅", "花店", "教室", "海边", "森林", "背景", "前景"],
    视觉表现: ["光线", "光影", "反差", "色调", "颗粒", "质感", "光斑", "逆光", "侧光", "柔光", "色温", "配色", "高光", "阴影", "溢光"],
    摄影: ["镜头", "焦段", "景深", "机位", "近景", "特写", "远景", "全景", "构图", "虚化", "对焦", "平视", "俯拍", "仰拍"],
  };

  function splitClauses(text) {
    return String(text || "")
      .split(/[，,。；;、\n\r]+/)
      .map((clause) => clause.trim())
      .filter(Boolean);
  }

  /** 名字 → 槽位，长的优先（「场景地点」不能被「场景」先吃掉）。 */
  function nameList(slotOf) {
    const map = new Map();
    for (const field of G().FIELD_ORDER || []) {
      const slot = slotOf[field];
      if (slot && !map.has(field)) map.set(field, slot);
    }
    for (const [alias, slot] of Object.entries(ALIASES)) {
      if (!map.has(alias)) map.set(alias, slot);
    }
    return [...map.entries()]
      .map(([name, slot]) => ({ name, slot }))
      .sort((a, b) => b.name.length - a.name.length);
  }

  /** 措辞原文 → 它可能属于哪些槽位。同一个值跨字段时集合会 >1，那就不能拿来判定。 */
  let valueCache = null;
  function valueList() {
    if (valueCache) return valueCache;
    const slotOf = ZH.fieldSlotMap();
    const byText = new Map();
    const add = (text, slot) => {
      if (typeof text !== "string" || text.length < 2 || !slot) return;
      if (!byText.has(text)) byText.set(text, new Set());
      byText.get(text).add(slot);
    };
    for (const [field, values] of Object.entries(G().FIELD_OPTIONS || {})) {
      const slot = slotOf[field];
      for (const value of values || []) add(value, slot);
    }
    // 渲染文案（「25岁左右」这种）和选项值不同，一并收进来
    for (const [field, texts] of Object.entries(ZH.T.fieldText || {})) {
      const slot = slotOf[field];
      for (const text of Object.values(texts || {})) add(text, slot);
    }
    valueCache = [...byText.entries()]
      .map(([text, slots]) => ({ text, slots }))
      .sort((a, b) => b.text.length - a.text.length);
    return valueCache;
  }

  function classify(clause, context) {
    for (const { name, slot } of context.names) {
      if (!clause.startsWith(name)) continue;
      const tail = clause.slice(name.length);
      if (PREFIX_VERBS.some((verb) => tail.startsWith(verb))) return { slot, via: "reverse" };
    }

    // 最长优先；归属不唯一的条目直接跳过，往下找更短但唯一的那条（平票就留给下一层）
    for (const entry of context.values) {
      if (entry.slots.size !== 1) continue;
      if (clause.includes(entry.text)) return { slot: [...entry.slots][0], via: "value" };
    }

    for (const { name, slot } of context.names) {
      if (clause.includes(name)) return { slot, via: "field" };
    }

    // 按命中字符数打分，不按命中条数：命中「衬衫」比命中「腰」更有说服力
    let best = null;
    let bestHits = 0;
    let tie = false;
    for (const slot of SLOT_ORDER) {
      let hits = 0;
      for (const word of KEYWORDS[slot] || []) if (clause.includes(word)) hits += word.length;
      if (hits > bestHits) {
        best = slot;
        bestHits = hits;
        tie = false;
      } else if (hits === bestHits && hits > 0) {
        tie = true;
      }
    }
    if (best && !tie) return { slot: best, via: "keyword" };
    return null;
  }

  /**
   * 拆一条提示词。返回 { slots: {槽位: 文本}, unmatched: [句子], stats: {各层命中数} }。
   * slots 里只有拆出东西的槽位，没拆出来的不出现（不写空串，免得覆盖掉空格子）。
   */
  ZH.dismantle = function (text) {
    const slotOf = ZH.fieldSlotMap();
    const context = { names: nameList(slotOf), values: valueList() };
    const slots = {};
    const unmatched = [];
    const placed = new Set();
    const stats = { reverse: 0, value: 0, field: 0, keyword: 0, none: 0 };

    for (const clause of splitClauses(text)) {
      const hit = classify(clause, context);
      if (!hit) {
        unmatched.push(clause);
        stats.none += 1;
        continue;
      }
      const mark = `${hit.slot}|${clause}`;
      if (placed.has(mark)) continue;
      placed.add(mark);
      stats[hit.via] += 1;
      slots[hit.slot] = slots[hit.slot] ? `${slots[hit.slot]}，${clause}` : clause;
    }
    return { slots, unmatched, stats };
  };

  ZH.DISMANTLE_SLOT_ORDER = SLOT_ORDER;
  ZH.splitClauses = splitClauses;

  /**
   * 一句结果统计，工作台面板和素材详情共用。
   * 模型版（llmMerge）的 stats 只有 model/none，没有四层命中数，所以分开说。
   */
  ZH.dismantleSummary = function (result, note) {
    const filled = Object.keys(result.slots).length;
    const s = result.stats || {};
    let detail;
    if (!filled) {
      detail = `一句都没认出来，${result.unmatched.length} 句全在未归类里。`;
    } else if (typeof s.reverse === "number") {
      detail = `拆出 ${filled} 格，未归类 ${result.unmatched.length} 句（反模板 ${s.reverse} / 词库 ${s.value} / 字段名 ${s.field} / 关键词 ${s.keyword}）。确认后点「填入槽位」。`;
    } else {
      detail = `模型拆出 ${filled} 格，未归类 ${result.unmatched.length} 句。确认后点「填入槽位」。`;
    }
    return note ? `${note}${detail}` : detail;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
