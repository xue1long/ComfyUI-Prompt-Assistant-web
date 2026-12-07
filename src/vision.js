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

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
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
