// 素材库的自检：id / 文件名 / 元数据 / 筛选 / 标签计数。跑法：node tools/check_library.js
// File System Access 只能在浏览器里跑，这里只测纯函数。
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const T = JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8"));
globalThis.ZH = { T };
require(path.join(root, "src", "compose.js"));
require(path.join(root, "src", "slots.js"));
require(path.join(root, "src", "dismantle.js"));
require(path.join(root, "src", "llm.js"));
require(path.join(root, "src", "vision.js"));
require(path.join(root, "src", "library.js"));

let bad = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) return;
  bad += 1;
  failures.push(`${label}${detail ? `：${detail}` : ""}`);
}

// 1. 编号：前缀、补零、解析往返
check("格式 ZP-0001", ZH.libFormatId(1) === "ZP-0001", ZH.libFormatId(1));
check("四位不够就溢出不分段", ZH.libFormatId(12345) === "ZP-12345", ZH.libFormatId(12345));
check("解析回数字", ZH.libParseId("ZP-0042") === 42, String(ZH.libParseId("ZP-0042")));
check("坏 id 解析成 0", ZH.libParseId("AW-0042") === 0 && ZH.libParseId("") === 0);
check("前缀不撞 Media-library", ZH.libIdPrefix() !== "AW-");

// 2. 文件名：Windows 非法字符必须清掉，且不能变成空
check("斜杠换掉", !ZH.libSafeName("a/b.png").includes("/"));
check("冒号换掉", !ZH.libSafeName("c:d.png").includes(":"));
check("通配符换掉", !/[?*"<>|]/.test(ZH.libSafeName('x?y*z"w.png')));
check("尾部点去掉", !ZH.libSafeName("名字.").endsWith("."));
check("空名字有兜底", ZH.libSafeName("   ") === "image.png", ZH.libSafeName("   "));
check("中文名保留", ZH.libSafeName("截图 2026.png") === "截图 2026.png", ZH.libSafeName("截图 2026.png"));
check("超长截断", ZH.libSafeName("x".repeat(200)).length <= 80);

// 3. 元数据：平铺、字段齐全、id 与时间由调用方给
const meta = ZH.libMetadata({
  id: "ZP-0001",
  ext: "png",
  width: 960,
  height: 1280,
  slots: { 画面基础: "竖幅人像，中画幅胶片质感", 服装: "" },
  name: "图.png",
  fileName: "图.png",
  provider: "MiniMax",
  model: "MiniMax-M4",
  createdAt: "2026-12-06T10:00:00.000Z",
});
check("id 原样", meta.id === "ZP-0001");
check("ext 大写", meta.ext === "PNG", meta.ext);
check("宽高进得去", meta.width === 960 && meta.height === 1280);
check("标签默认空数组", Array.isArray(meta.tags) && meta.tags.length === 0);
check("标题取第一段非空槽位", meta.title === "竖幅人像，中画幅胶片质感", meta.title);
check("空槽位不算标题", !meta.title.includes("服装"));
check("origin 记文件名", meta.origin.name === "图.png" && meta.origin.file === "图.png");
check("没有嵌套的 slots 混进元数据", !("slots" in meta));

const noSlots = ZH.libMetadata({ id: "ZP-0002" });
check("没槽位也有标题", noSlots.title === "未命名素材", noSlots.title);

// 4. prompt.md 文本：按槽位顺序拼，空的不留空档
const text = ZH.libPromptText({ 摄影: "85mm 特写", 画面基础: "竖幅人像", 服装: "" });
check("按组句顺序拼", text.startsWith("竖幅人像"), text);
check("空槽位不出现双句号", !text.includes("。。"), text);
check("两句之间只有一个分隔", text.split("。").filter(Boolean).length === 2, text);

// 5. 筛选：查词、标签 OR
const assets = [
  { id: "ZP-0003", metadata: { id: "ZP-0003", title: "夏日庭院写真", tags: ["写真", "日系"], model: "M4", origin: { name: "庭院.png" } } },
  { id: "ZP-0002", metadata: { id: "ZP-0002", title: "室内私房", tags: ["写真"], model: "gpt", origin: { name: "旧梦似他乡.jpg" } } },
  { id: "ZP-0001", metadata: { id: "ZP-0001", title: "冷调街拍", tags: ["街拍"], model: "M4", origin: { name: "street.png" } } },
];
check("无条件下全出", ZH.libFilter(assets, {}).length === 3);
check("查标题", ZH.libFilter(assets, { query: "庭院" }).length === 1);
check("查标签", ZH.libFilter(assets, { query: "日系" }).length === 1);
check("查模型名", ZH.libFilter(assets, { query: "gpt" }).length === 1);
check("查编号", ZH.libFilter(assets, { query: "ZP-0001" }).length === 1);
check("查原始文件名", ZH.libFilter(assets, { query: "旧梦" }).length === 1);
check("没 origin 也不炸", ZH.libFilter([{ id: "ZP-0009", metadata: { id: "ZP-0009", title: "x" } }], { query: "x" }).length === 1);
check("单标签", ZH.libFilter(assets, { tags: ["日系"] }).length === 1);
check("多标签是 OR", ZH.libFilter(assets, { tags: ["日系", "街拍"] }).length === 2);
check("标签 + 查词同时生效", ZH.libFilter(assets, { tags: ["写真"], query: "室内" }).length === 1);
check("查不到就空", ZH.libFilter(assets, { query: "不存在的东西" }).length === 0);

// 6. 标签带计数：按次数降序，同数按名字
const counts = ZH.libTagCounts(assets);
check("计数条数", counts.length === 3, JSON.stringify(counts));
check("写真出现两次", counts[0][0] === "写真" && counts[0][1] === 2, JSON.stringify(counts[0]));
check("缺 tags 不炸", ZH.libTagCounts([{ id: "ZP-0009", metadata: {} }]).length === 0);

for (const failure of failures) console.log(`✗ ${failure}`);
console.log(`素材库自检：${failures.length ? "有失败" : "全部通过 ✓"}`);
process.exit(bad === 0 ? 0 : 1);
