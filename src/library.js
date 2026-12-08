/**
 * 素材库：用 File System Access API 把素材写成本机真目录。
 *
 * 布局照抄 Media-library 的「一素材一目录」：
 *   <库>/metadata.json              库级：lastId / schemaVersion
 *   <库>/items/ZP-0001/
 *        <原文件名>                 原图，不转码
 *        thumb.webp                 缩略图，可重建
 *        metadata.json              结构化字段（权威）
 *        prompt.md                  模型写出的那 10 段
 *        prompt.prev.md             被覆盖之前那一版（有旧内容才写）
 *        slots.json                 10 个槽位（结构化留一份）
 *
 * shortcut: 浏览器没有 rename，写不成「暂存目录再原子改名」；改成 metadata.json
 * 最后写——半截目录没有 metadata.json，扫描时直接跳过，不会变成坏素材。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  const PREFIX = "ZP-";
  const ID_RE = /^ZP-\d+$/;
  const ROOT_META = "metadata.json";
  const SCHEMA = 1;

  ZH.libSupported = () => typeof global.showDirectoryPicker === "function";
  ZH.libIdPrefix = () => PREFIX;

  /** ZP-0001。位宽和 Media-library 的 AW- 一致，够到 9999 再谈加宽。 */
  ZH.libFormatId = (n) => `${PREFIX}${String(n).padStart(4, "0")}`;
  ZH.libParseId = (id) => {
    const match = ID_RE.exec(String(id || ""));
    return match ? Number(String(id).slice(PREFIX.length)) : 0;
  };

  /** 用户的文件名什么都有，Windows 上 `\ / : * ? " < > |` 都是非法的。 */
  ZH.libSafeName = function (name) {
    const cleaned = String(name || "").trim()
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
      .replace(/[. ]+$/, "")
      .slice(0, 80);
    return cleaned || "image.png";
  };

  /** 标题取第一段非空槽位，截断——和 Media-library 的 titleOf 一个思路。 */
  ZH.libTitle = function (slots) {
    const order = ZH.DISMANTLE_SLOT_ORDER || [];
    const texts = Object.values(slots || {}).filter((text) => typeof text === "string" && text.trim());
    for (const key of order) {
      const text = slots && slots[key];
      if (typeof text === "string" && text.trim()) return text.trim().slice(0, 40);
    }
    return texts.length ? texts[0].slice(0, 40) : "未命名素材";
  };

  ZH.libPromptText = function (slots) {
    const order = ZH.DISMANTLE_SLOT_ORDER || [];
    return order.map((key) => (slots && slots[key] ? slots[key] : "")).filter(Boolean).join("。");
  };

  /** 素材元数据。键名平铺，写的和读的是同一份。 */
  ZH.libMetadata = function (shot) {
    const slots = shot.slots || {};
    return {
      id: shot.id,
      title: ZH.libTitle(slots),
      type: "image",
      ext: String(shot.ext || "PNG").toUpperCase(),
      width: shot.width || 0,
      height: shot.height || 0,
      tags: Array.isArray(shot.tags) ? shot.tags : [],
      provider: shot.provider || "",
      model: shot.model || "",
      createdAt: shot.createdAt || new Date().toISOString(),
      updatedAt: shot.createdAt || new Date().toISOString(),
      origin: { name: shot.name || "", file: shot.fileName || "" },
    };
  };

  // ---- File System Access ----

  function dir(db, name) {
    return db.getDirectoryHandle(name, { create: true });
  }

  async function readJSON(dirHandle, name) {
    try {
      const handle = await dirHandle.getFileHandle(name);
      return JSON.parse(await (await handle.getFile()).text());
    } catch (error) {
      return null;
    }
  }

  async function writeFile(dirHandle, name, data) {
    const handle = await dirHandle.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  }

  async function writeJSON(dirHandle, name, value) {
    await writeFile(dirHandle, name, JSON.stringify(value, null, 2));
  }

  async function readRootMeta(root) {
    const meta = await readJSON(root, ROOT_META);
    return meta && typeof meta === "object" ? meta : { schemaVersion: SCHEMA, lastId: 0 };
  }

  /** 让用户挑一个库目录，并把句柄存进 IndexedDB，下次不用再挑。 */
  ZH.libPick = async function () {
    const handle = await global.showDirectoryPicker({ id: "zh-prompt-library", mode: "readwrite" });
    await zhStoreHandle(handle);
    return handle;
  };

  ZH.libRestore = () => zhReadHandle();

  ZH.libPermission = async function (handle, request) {
    if (!handle || !handle.queryPermission) return false;
    const options = { mode: "readwrite" };
    if ((await handle.queryPermission(options)) === "granted") return true;
    if (!request) return false;
    return (await handle.requestPermission(options)) === "granted";
  };

  const HANDLE_DB = "zh-prompt-library-handle";
  function openHandleDB() {
    return new Promise((resolve) => {
      if (typeof indexedDB === "undefined") return resolve(null);
      const request = indexedDB.open(HANDLE_DB, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("h")) request.result.createObjectStore("h");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
  }

  async function zhStoreHandle(handle) {
    const db = await openHandleDB();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction("h", "readwrite");
      tx.objectStore("h").put(handle, "root");
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
  }

  async function zhReadHandle() {
    const db = await openHandleDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction("h", "readonly");
      const get = tx.objectStore("h").get("root");
      get.onsuccess = () => resolve(get.result || null);
      get.onerror = () => resolve(null);
    });
  }

  async function assetURL(dirHandle, name, type) {
    try {
      const handle = await dirHandle.getFileHandle(name);
      const file = await handle.getFile();
      return URL.createObjectURL(type ? new Blob([file], { type }) : file);
    } catch (error) {
      return "";
    }
  }

  /**
   * 扫一遍库。只认带 metadata.json 的目录，半截目录自动跳过。
   * 返回 [{ id, metadata, imageUrl, thumbUrl }]，按 id 倒序（新的在前）。
   */
  ZH.libList = async function (root) {
    const items = await dir(root, "items");
    const assets = [];
    for await (const [name, entry] of items.entries()) {
      if (entry.kind !== "directory" || !ID_RE.test(name)) continue;
      const metadata = await readJSON(entry, "metadata.json");
      if (!metadata || !metadata.id) continue;
      const file = (metadata.origin && metadata.origin.file) || "";
      assets.push({
        id: metadata.id,
        metadata,
        imageUrl: file ? await assetURL(entry, file) : "",
        thumbUrl: (await assetURL(entry, "thumb.webp")) || (file ? await assetURL(entry, file) : ""),
      });
    }
    assets.sort((a, b) => ZH.libParseId(b.id) - ZH.libParseId(a.id));
    return assets;
  };

  /** 存一张素材。metadata.json 最后写，写完才推进 lastId。 */
  ZH.libSave = async function (root, shot) {
    const meta = await readRootMeta(root);
    const id = ZH.libFormatId((meta.lastId || 0) + 1);
    const items = await dir(root, "items");
    const target = await dir(items, id);

    const fileName = ZH.libSafeName(shot.fileName || shot.name || "image.png");
    await writeFile(target, fileName, shot.blob);
    if (shot.thumb) await writeFile(target, "thumb.webp", shot.thumb);

    const slots = shot.slots || {};
    await writeFile(target, "prompt.md", ZH.libPromptText(slots));
    await writeJSON(target, "slots.json", slots);

    const metadata = ZH.libMetadata({ ...shot, id, fileName });
    await writeJSON(target, "metadata.json", metadata);

    await writeJSON(root, ROOT_META, {
      schemaVersion: SCHEMA,
      lastId: Math.max(meta.lastId || 0, ZH.libParseId(id)),
    });
    return { id, metadata };
  };

  /** 改标签：只写 metadata.json，图片和提示词一个字不碰。 */
  ZH.libSetTags = async function (root, id, tags) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    const metadata = await readJSON(target, "metadata.json");
    if (!metadata) throw new Error(`素材 ${id} 的 metadata.json 读不出来`);
    metadata.tags = tags;
    metadata.updatedAt = new Date().toISOString();
    await writeJSON(target, "metadata.json", metadata);
    return metadata;
  };

  ZH.libReadPrompt = async function (root, id) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    try {
      const handle = await target.getFileHandle("prompt.md");
      return await (await handle.getFile()).text();
    } catch (error) {
      return "";
    }
  };

  /** 读这条素材的画面拆解报告（reverse.md）；没有就返回空串，不是错误。 */
  ZH.libReadReport = async function (root, id) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    try {
      const handle = await target.getFileHandle("reverse.md");
      return await (await handle.getFile()).text();
    } catch (error) {
      return "";
    }
  };

  /** 读这条素材的拆解存档（dismantle.json）；没有就返回 null，不是错误。 */
  ZH.libReadDismantle = async function (root, id) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    return readJSON(target, "dismantle.json");
  };

  /** 写拆解存档：拆出结果、人工指派都落这里，下次点「拆解到槽位」直接读，不再重拆。 */
  ZH.libSetDismantle = async function (root, id, record) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    await writeJSON(target, "dismantle.json", record);
  };

  /**
   * 把报告路线的结果写回一条素材：reverse.md 存五节报告，prompt.md 存正向词。
   *
   * 与 libSetPrompt 的区别：这里不写 slots.json —— 报告路线不产出 10 格，
   * 旧素材已有的 slots.json 保持原样不删。
   * 标题取正向词开头：新提示词的第一段就是「媒介 + 画幅机位」，天然能当标题。
   */
  ZH.libSetReport = async function (root, id, report, prompt, ai) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    const metadata = await readJSON(target, "metadata.json");
    if (!metadata) throw new Error(`素材 ${id} 的 metadata.json 读不出来`);

    const old = await ZH.libReadPrompt(root, id);
    if (old.trim()) await writeFile(target, "prompt.prev.md", old);

    await writeFile(target, "reverse.md", report);
    await writeFile(target, "prompt.md", prompt);
    const title = String(prompt || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (title) metadata.title = title;
    metadata.provider = (ai && ai.provider && ai.provider.name) || "";
    metadata.model = (ai && ai.model) || "";
    metadata.updatedAt = new Date().toISOString();
    await writeJSON(target, "metadata.json", metadata);
    return metadata;
  };

  /**
   * 二次校验结果追加成报告的第 6 节。
   * 已有第 6 节就先摘掉再接——重跑复核不该越接越长。
   */
  ZH.libAppendRecheck = async function (root, id, recheck) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    const metadata = await readJSON(target, "metadata.json");
    if (!metadata) throw new Error(`素材 ${id} 的 metadata.json 读不出来`);

    const old = await ZH.libReadReport(root, id);
    if (!old.trim()) throw new Error("这条素材还没有画面拆解报告，先点「读图写词」");

    const base = old.split("\n## 6. ")[0].replace(/\s+$/, "");
    const next = `${base}\n\n## 6. 二次校验\n\n${recheck}\n`;
    await writeFile(target, "reverse.md", next);
    metadata.updatedAt = new Date().toISOString();
    await writeJSON(target, "metadata.json", metadata);
    return next;
  };

  /** 读素材的图给模型看：原图没了就退到 thumb.webp，并说明用的是哪张。 */
  ZH.libReadImage = async function (root, id, fileName) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    const pick = async (name) => {
      if (!name) return null;
      try {
        return await (await target.getFileHandle(name)).getFile();
      } catch (error) {
        return null;
      }
    };
    const original = await pick(fileName);
    if (original) return { file: original, fromThumb: false };
    const thumb = await pick("thumb.webp");
    return thumb ? { file: thumb, fromThumb: true } : null;
  };

  /**
   * 把读图结果写回一条已有素材：旧提示词先另存 prompt.prev.md，metadata.json 最后写。
   * 标题跟着重算（卡片上「未命名素材」会变成第一段），模型记成这次读图的那家。
   */
  ZH.libSetPrompt = async function (root, id, slots, ai) {
    const items = await dir(root, "items");
    const target = await dir(items, id);
    const metadata = await readJSON(target, "metadata.json");
    if (!metadata) throw new Error(`素材 ${id} 的 metadata.json 读不出来`);

    const old = await ZH.libReadPrompt(root, id);
    if (old.trim()) await writeFile(target, "prompt.prev.md", old);

    await writeFile(target, "prompt.md", ZH.libPromptText(slots));
    await writeJSON(target, "slots.json", slots);
    metadata.title = ZH.libTitle(slots);
    metadata.provider = (ai && ai.provider && ai.provider.name) || "";
    metadata.model = (ai && ai.model) || "";
    metadata.updatedAt = new Date().toISOString();
    await writeJSON(target, "metadata.json", metadata);
    return metadata;
  };

  /** 筛选：查词命中标题/标签，多个标签之间是 OR（层内 OR，和 Media-library 一致）。 */
  ZH.libFilter = function (assets, options) {
    const query = String((options && options.query) || "").trim().toLowerCase();
    const tags = (options && options.tags) || [];
    return assets.filter((asset) => {
      const meta = asset.metadata || {};
      if (tags.length) {
        const own = Array.isArray(meta.tags) ? meta.tags : [];
        if (!tags.some((tag) => own.includes(tag))) return false;
      }
      if (!query) return true;
      const hay = [meta.title, meta.model, meta.provider, asset.id, meta.origin && meta.origin.name]
        .concat(Array.isArray(meta.tags) ? meta.tags : [])
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  };

  /** 标签带：每个标签多少个素材，按出现次数降序。 */
  ZH.libTagCounts = function (assets) {
    const counts = new Map();
    for (const asset of assets) {
      const tags = Array.isArray(asset.metadata && asset.metadata.tags) ? asset.metadata.tags : [];
      for (const tag of tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
