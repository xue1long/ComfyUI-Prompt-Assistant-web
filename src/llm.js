/**
 * 模型接入：一家一键的 OpenAI 兼容客户端（GET {base}/models、POST {base}/chat/completions）。
 *
 * 只做 OpenAI 兼容协议，一家也不单独适配：加一家厂商 = 往 PROVIDERS 里塞一行。
 * 这里只管拼 URL、拼请求、解析返回；发请求在 ui.js，因为要处理 CORS 报错和界面状态。
 *
 * shortcut: 各家 baseURL 是凭记忆填的默认值，可能过时，所以每一个都可改；
 * 换成从远端拉一张目录表，是后面的事。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  /** 内置厂商。baseURL 可改；model 只是预填一个能跑的值。 */
  const PROVIDERS = [
    { id: "deepseek", name: "DeepSeek", baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat" },
    { id: "openai", name: "OpenAI", baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini" },
    { id: "moonshot", name: "Moonshot 月之暗面", baseURL: "https://api.moonshot.cn/v1", model: "" },
    { id: "qwen", name: "阿里云百炼（通义）", baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
    { id: "zhipu", name: "智谱 BigModel", baseURL: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" },
    { id: "minimax", name: "MiniMax", baseURL: "https://api.minimax.cn/v1", model: "MiniMax-M4" },
    { id: "openrouter", name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", model: "" },
    { id: "siliconflow", name: "硅基流动", baseURL: "https://api.siliconflow.cn/v1", model: "" },
    { id: "ollama", name: "本地 Ollama", baseURL: "http://127.0.0.1:11434/v1", model: "" },
    { id: "custom", name: "自定义（填 Base URL）", baseURL: "", model: "" },
  ];

  ZH.llmProviders = () => PROVIDERS;
  ZH.llmProvider = (id) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[PROVIDERS.length - 1];

  function joinURL(base, path) {
    const trimmed = String(base || "").trim().replace(/\/+$/, "");
    return `${trimmed}${path}`;
  }
  ZH.llmModelsUrl = (base) => joinURL(base, "/models");
  ZH.llmChatUrl = (base) => joinURL(base, "/chat/completions");

  ZH.llmAuthHeaders = (apiKey) => (apiKey ? { Authorization: `Bearer ${apiKey}` } : {});

  /** 模型清单：标准 {data:[]}，也认有些网关的 {models:[]}；只认 id，没有 id 的条目跳过而不是整单失败。 */
  ZH.llmParseModels = function (data) {
    const list = Array.isArray(data?.data) ? data.data
      : Array.isArray(data?.models) ? data.models
        : [];
    return list
      .map((item) => (typeof item === "string" ? item : item && item.id))
      .filter((id) => typeof id === "string" && id.length > 0);
  };

  /** 分类器的系统约束：只让它输出标签，句子文本永远不经过模型，所以不可能被改写。 */
  const SLOT_HINTS = [
    "画面基础=画幅/成像媒介/写真主题",
    "人物身份=年龄/族裔",
    "人物细节=脸型/五官/肤色/妆容",
    "体型=身形/线条",
    "发型=发色/长度/刘海",
    "服装=上装/下装/鞋袜",
    "姿态=动作/视线/表情",
    "场景=地点/时间/环境",
    "视觉表现=光线/配色/质感",
    "摄影=景别/机位/镜头/景深",
  ];

  ZH.llmClassifierPrompt = function (clauses) {
    return [
      "你是中文人像摄影提示词的分类器。",
      "把下面每一条句子归到唯一一个槽位，只能从这 10 个里选：" + ZH.DISMANTLE_SLOT_ORDER.join(" / ") + "。",
      "槽位含义：" + SLOT_HINTS.join("；") + "。",
      "拿不准就填 null。不要改写句子、不要合并、不要新增。",
      `只输出 JSON：{"labels": [...]}。labels 必须是长度正好 ${clauses.length} 的数组，顺序与下面编号一致。`,
      "句子：",
      clauses.map((clause, i) => `${i + 1}. ${clause}`).join("\n"),
    ].join("\n");
  };

  /**
   * 从模型输出里抠出 JSON：容忍 ```json 包裹和前后寒暄。
   * 拆解（标签数组）和看图写词（槽位对象）共用这一份，别写两套。
   */
  ZH.llmExtractJSON = function (raw) {
    const text = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!text) return null;
    const cleaned = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch (error) {
      const from = cleaned.indexOf("{");
      const to = cleaned.lastIndexOf("}");
      if (from < 0 || to <= from) return null;
      try {
        return JSON.parse(cleaned.slice(from, to + 1));
      } catch (inner) {
        return null;
      }
    }
  };

  /**
   * 校验模型回的标签。三条硬规则：条数必须等于句子数、槽位名必须在 10 个之内、
   * 认不出的名字一律当 null（落进未归类），绝不猜它想说的是哪一格。
   */
  ZH.llmParseLabels = function (raw, expected) {
    const text = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!text) return { error: "模型没有返回内容" };

    const parsed = ZH.llmExtractJSON(text);
    if (parsed === null) return { error: "模型返回的不是 JSON" };

    const labels = Array.isArray(parsed) ? parsed : parsed && (parsed.labels || parsed.slots);
    if (!Array.isArray(labels)) return { error: "模型返回里没有 labels 数组" };
    if (labels.length !== expected) {
      return { error: `模型回了 ${labels.length} 个标签，应该有 ${expected} 个` };
    }

    const allowed = new Set(ZH.DISMANTLE_SLOT_ORDER);
    return {
      labels: labels.map((label) => {
        if (label === null || label === undefined) return null;
        const name = String(label).trim();
        return allowed.has(name) ? name : null;
      }),
    };
  };

  /** 按标签合并成槽位文本。返回结构和规则版一致，界面不用分两套。 */
  ZH.llmMerge = function (clauses, labels) {
    const slots = {};
    const unmatched = [];
    const placed = new Set();
    clauses.forEach((clause, i) => {
      const slot = labels[i];
      if (!slot) {
        unmatched.push(clause);
        return;
      }
      const mark = `${slot}|${clause}`;
      if (placed.has(mark)) return;
      placed.add(mark);
      slots[slot] = slots[slot] ? `${slots[slot]}，${clause}` : clause;
    });
    return { slots, unmatched, stats: { model: clauses.length, none: unmatched.length } };
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
