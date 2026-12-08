/**
 * 看图写词：把一张图片交给视觉模型，换回 10 个槽位的中文提示词。
 *
 * 纯逻辑都在这里（拼提示词、校验返回、压图、入库）；发请求在 ui.js。
 * 图片存 IndexedDB：localStorage 那个 payload 每次按键都要全量序列化，
 * 塞进几 MB 的 base64 会让打字直接卡住，也会把整个存档写爆配额。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  const ACCEPT = ["image/png", "image/jpeg", "image/webp"];
  const MAX_BYTES = 20 * 1024 * 1024; // 原图上限；发出去的那份会压到 ~1MB
  const SEND_MAX_EDGE = 2048;
  const SEND_QUALITY = 0.85;

  ZH.visionAccept = () => ACCEPT.slice();
  ZH.visionMaxBytes = () => MAX_BYTES;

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

  ZH.visionPrompt = function () {
    return [
      "你是一名中文人像摄影提示词的撰写者。看这张照片，把它写成一条中文提示词。",
      "严格输出 JSON，键必须正好是这 10 个槽位：" + ZH.DISMANTLE_SLOT_ORDER.join(" / ") + "。",
      "槽位含义：" + SLOT_HINTS.join("；") + "。",
      "写法要求：连续的中文摄影执行语言；不堆标签；不写画质词（8K、杰作、best quality 之类）；每格一句，照片里看不出来的就写成空字符串，不要编造。",
      '只输出 JSON，例如 {"画面基础":"…","人物身份":"…"}。',
    ].join("\n");
  };

  /** 三条硬规则：JSON 要合法、只认这 10 个键、一格都没有算失败。 */
  ZH.visionParseSlots = function (raw) {
    const parsed = ZH.llmExtractJSON(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: "模型返回的不是 JSON 对象" };
    }
    const slots = {};
    for (const key of ZH.DISMANTLE_SLOT_ORDER) {
      const value = parsed[key];
      if (typeof value === "string" && value.trim()) slots[key] = value.trim();
    }
    if (!Object.keys(slots).length) return { error: "模型没给出可用的结构化结果" };
    return { slots };
  };

  /**
   * 画面基础里的画幅按真实像素校正：模型把竖图说成横幅是常事，这个是事实不是判断。
   * 其它格原样不动。
   */
  ZH.visionFixAspect = function (slots, width, height) {
    if (!slots || !(width > 0) || !(height > 0)) return slots;
    const text = slots["画面基础"];
    if (typeof text !== "string" || !text.trim()) return slots;
    const aspect = width >= height ? "横幅" : "竖幅";
    const rest = text.trim().replace(/^(?:横幅|竖幅)[，,、\s]*/, "").trim();
    if (!rest) {
      slots["画面基础"] = aspect;
      return slots;
    }
    slots["画面基础"] = /^(人像|肖像|半身|全身|特写)/.test(rest) ? `${aspect}${rest}` : `${aspect}，${rest}`;
    return slots;
  };

  // ---- 素材详情的「读图写词」走报告路线：一次调用换回五节报告 + 正向词 ----
  // 与上面的 10 格路线分开：工作台要 10 格填槽位，素材详情要可归档的拆解报告。

  const REPORT_SECTIONS = [
    "## 1. 基础判定",
    "## 2. 画面拆解",
    "## 3. 正向提示词",
    "## 4. 负面提示词",
    "## 5. 存疑项",
  ];

  ZH.reportSections = () => REPORT_SECTIONS.slice();

  /**
   * 报告提示词。宽高传进来是为了让画幅判定落在事实上——
   * 模型把竖图说成横幅是常事，这里直接告诉它真实像素。
   */
  ZH.reportPrompt = function (width, height) {
    const size = width > 0 && height > 0
      ? `这张图的实际像素是 ${width}×${height}，画幅按这个判（宽 > 高为横幅，高 > 宽为竖幅）。`
      : "";
    return [
      "你是资深商业人像/摄影提示词工程师，擅长从单张图片逆向还原可直接用于 AI 生图的精准 prompt。",
      "目标不是笼统描述画面，而是最大限度还原：画面结构、主体类型、镜头语言、光影关系、色彩氛围、材质细节、场景信息、空间层次、情绪气质、画面风格，并给出负面限制。",
      size,
      "",
      "# 工作流程（严格按序，禁止跳步）",
      "第 1 步 · 硬性判定：用途类型（广告素材 / 游戏美宣KV / 社媒内容图 / 产品商拍 / 人像写真 / 电影剧照 / 插画海报 / 3D角色美宣 / 电商主图 / 建筑室内 / 食物摄影 / 动物摄影 / 风景城市场景 / 平面海报 / 其他）；媒介类型（真人摄影 / 写实3D / 半写实3D / 二次元插画 / 厚涂插画 / 扁平矢量 / 产品渲染 / UI平面 / 混合媒介）；主体类型（人物 / 产品 / 动物 / 食物 / 建筑室内 / 自然风景 / 城市场景 / 交通工具 / 植物 / 平面海报 / 抽象图形）。",
      "第 2 步 · 按清单逐项观察：A 构图与镜头（画幅比例、景别、机位、主体位置与占比、留白方向、前景遮挡与框景、透视关系、前中后景分层）；B 人物（年龄感、人种、发型发色发量、五官、妆容唇色、表情、视线朝向、头部角度、左手右手分别做什么、姿态与左右腿、服装上下装层次与具体颜色与面料、配饰与鞋袜左右脚）；C 道具与场景（手持物、家具陈设、背景元素、场景性质、按前景→中景→背景）；D 光影与色彩（主光方向、光质、轮廓光、阴影位置与软硬、曝光倾向、色温、饱和度、主色与点缀色、景深与背景虚化程度）；E 情绪与风格（情绪气质、质感、水印 UI 文字一律记录并列入负面）。",
      "看不清的项写「不可见」，禁止臆造。",
      "第 3 步 · 输出前自检：① 左右核对（穿袜、持物、手脚方向禁止写反）② 数量核对（人物、包袋、家具、道具）③ 层次核对（服装内外层、场景前中后景）④ 精度核对（颜色写具体色、材质写面料名，禁用「好看的 / 精致的 / 唯美的」）⑤ 媒介核对（正向词写明媒介边界，负面词排除其余易混淆媒介）⑥ 排除核对（水印、账号 ID、logo、乱码文字、畸变肢体、多余人物、错误透视进负面词）⑦ 存疑核对（无法确认的列入存疑项）。",
      "",
      "# 输出要求",
      "严格输出一个 JSON 对象，只输出 JSON。键固定为两个：",
      "report —— 字符串，按下面的五节 Markdown 写完整报告，节标题必须逐字包含：",
      "## 1. 基础判定（用途类型 / 媒介类型 / 主体类型 / 画幅比例）",
      "## 2. 画面拆解（构图镜头 / 人物主体 / 服装配饰 / 道具场景 / 光影色彩 / 情绪风格）",
      "## 3. 正向提示词（一段连贯、可直接复制的描述，顺序：媒介 → 画幅机位 → 主体人物 → 姿态表情 → 服装配饰 → 道具场景 → 光影色彩 → 氛围风格）",
      "## 4. 负面提示词（分五组：媒介错误类 / 人体结构类 / 画质光影类 / 场景干扰类 / 水印文字类）",
      "## 5. 存疑项（看不清或无法确认的细节；无则写「无」）",
      "prompt —— 字符串，只放第 3 节那段正向提示词本身，不含节标题、不含负面词。",
      "",
      "# 约束",
      "只基于图片可见信息描述，不脑补品牌、价格、剧情。提示词用中文，专有名词可保留英文。正向词密度适中，优先保证准确性与可复现性，不堆砌华丽辞藻。",
      "",
      "# 负面词通用词库（按需取用，写进第 4 节）",
      "媒介错误：3D渲染，CG建模，动漫，二次元，插画，厚涂，油画，扁平矢量，塑料质感",
      "人体结构：五官畸形，手部畸变，手指多余或缺失，肢体扭曲，比例失调，左右颠倒，鞋包配饰变形",
      "画质光影：过曝死白，暗部死黑，硬阴影，强霓虹光，低清晰度，模糊失焦，过度磨皮，塑料皮肤，噪点颗粒",
      "场景干扰：杂乱背景，道具漂浮，文字乱码，多余人像，错误透视，广角畸变",
      "水印文字：平台水印，账号ID，logo，签名，二维码，边角文字",
      "",
      '示例：{"report":"## 1. 基础判定\\n- 用途类型：人像写真\\n…","prompt":"真人摄影，竖幅 3:4……"}',
    ].filter(Boolean).join("\n");
  };

  /**
   * 报告解析。三条硬规则：
   * 正向词必须有（那是这一趟唯一的可执行产物）；报告正文必须有（否则没东西可展示）；
   * 五节里缺哪节不致命，记在 missing 里带回去。
   */
  ZH.reportParse = function (raw) {
    const parsed = ZH.llmExtractJSON(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: "模型返回的不是 JSON 对象" };
    }
    const report = typeof parsed.report === "string" ? parsed.report.trim() : "";
    const prompt = typeof parsed.prompt === "string" ? parsed.prompt.trim() : "";
    if (!prompt) return { error: "模型没给出正向提示词（prompt 为空）" };
    if (!report) return { error: "模型没给出拆解报告（report 为空）" };
    const missing = REPORT_SECTIONS.filter((heading) => !report.includes(heading));
    return { report, prompt, missing };
  };

  /**
   * 二次校验提示词：把刚生成的正向词连同原图一起发回来，让模型自己对照。
   * 注意这只是「降低出错概率」，不是客观比对——同一张图第一遍判错，第二遍很可能沿用同一个错。
   */
  ZH.recheckPrompt = function (prompt) {
    return [
      "你是校对。下面这段提示词是根据这张图写出来的，请对照原图逐项复核它写得对不对。",
      "",
      "重点核对七项：",
      "① 左右侧别：穿袜、持物、手脚方向是否与原图一致，禁止想当然。",
      "② 数量：人物、包袋、家具、道具各有几个。",
      "③ 层次：服装内外层、场景前中后景是否都写到了，有没有只写主体。",
      "④ 精度：颜色是否写成具体色，材质是否写成面料名，是否用了「好看的 / 精致的」这类空泛词。",
      "⑤ 媒介边界：是否写明了媒介类型与真实感等级。",
      "⑥ 排除项：水印、账号 ID、logo、乱码文字、畸变肢体、多余人物、错误透视是否漏进正向词。",
      "⑦ 臆造：有没有写了图上根本看不见的东西。",
      "",
      "# 输出要求",
      "严格输出一个 JSON 对象，只输出 JSON。键固定为 recheck，值为一段 Markdown 表格，四列固定：",
      "| 项目 | 原图实际 | 上一版表述 | 差异 |",
      "「差异」列只能取四个值之一：写错 / 漏写 / 过多 / 判断偏差。",
      "没有问题的项不要列。若逐项核对后确实没发现差异，recheck 直接写「未发现差异」，不要编造问题。",
      "",
      '示例：{"recheck":"| 项目 | 原图实际 | 上一版表述 | 差异 |\\n| 腿部 | 左腿穿袜 | 右腿穿袜 | 写错 |"}',
      "",
      "上一版提示词：",
      "<<<",
      prompt,
      ">>>",
    ].join("\n");
  };

  ZH.recheckParse = function (raw) {
    const parsed = ZH.llmExtractJSON(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: "模型返回的不是 JSON 对象" };
    }
    const recheck = typeof parsed.recheck === "string" ? parsed.recheck.trim() : "";
    if (!recheck) return { error: "模型没给出复核结果（recheck 为空）" };
    return { recheck };
  };

  function blobToDataURL(blob) {    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error("读不出这张图"));
      reader.readAsDataURL(blob);
    });
  }
  ZH.visionBlobToDataURL = blobToDataURL;

  /**
   * 发出去的那份压到长边 2048 / JPEG 0.85（原图不动，入库还是原图）。
   * 压不动就原样发——让厂商去报错，总比自己编个错误好。
   */
  ZH.visionDownscale = async function (file) {
    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
    } catch (error) {
      return { blob: file, width: 0, height: 0 };
    }
    const width = bitmap.width;
    const height = bitmap.height;
    const scale = Math.min(1, SEND_MAX_EDGE / Math.max(width, height));
    if (scale === 1 && file.size <= 1.5 * 1024 * 1024) {
      if (bitmap.close) bitmap.close();
      return { blob: file, width, height };
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return { blob: file, width, height };
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", SEND_QUALITY));
    return { blob: blob || file, width, height };
  };

  /** 缩略图：给素材卡片用，400px 够。原图另存，这个只是派生物。 */
  ZH.visionThumb = async function (blob, maxEdge) {
    const limit = maxEdge || 400;
    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      if (bitmap.close) bitmap.close();
      return await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    } catch (error) {
      return null;
    }
  };

  // ---- 旧素材（IndexedDB）：只留着做一次性迁移，新素材一律进磁盘素材库 ----

  const DB_NAME = "zh-prompt-shots";
  const STORE = "shots";
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  /** 存一张素材。存不进去就返回 {error}，绝不静默丢。 */
  ZH.visionSaveShot = async function (record) {
    const db = await openDB();
    if (!db) return { error: "这个浏览器不让存素材（隐私模式？），本次只在内存里" };
    try {
      const id = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const request = tx.objectStore(STORE).add(record);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("写入失败"));
      });
      return { id };
    } catch (error) {
      const quota = error && (error.name === "QuotaExceededError" || error.code === 22);
      return { error: quota ? "素材库空间不够了，先删几张再存" : `素材存不进去：${error.message || error}` };
    }
  };

  ZH.visionCountShots = async function () {
    const db = await openDB();
    if (!db) return 0;
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction(STORE, "readonly").objectStore(STORE).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("数不出来"));
      });
    } catch (error) {
      return 0;
    }
  };

  /** 迁移用：把所有旧记录读出来，清空旧库。 */
  ZH.visionTakeShots = async function () {
    const db = await openDB();
    if (!db) return [];
    try {
      const rows = await new Promise((resolve, reject) => {
        const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error("读不出来"));
      });
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
      return rows;
    } catch (error) {
      return [];
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
