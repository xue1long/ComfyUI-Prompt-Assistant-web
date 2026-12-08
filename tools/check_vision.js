// 看图写词的自检：提示词、槽位校验。跑法：node tools/check_vision.js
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

let bad = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) return;
  bad += 1;
  failures.push(`${label}${detail ? `：${detail}` : ""}`);
}

// 1. 提示词：槽位要齐、要求 JSON、明确别编造
const prompt = ZH.visionPrompt();
const SLOTS = ZH.DISMANTLE_SLOT_ORDER;
check("提示词含全部槽位", SLOTS.every((slot) => prompt.includes(slot)));
check("提示词要求 JSON", prompt.includes("JSON"));
check("提示词写明不许编造", prompt.includes("不要编造"));
check("提示词禁止画质词", prompt.includes("best quality"));

// 2. 收图范围：svg/gif 不在白名单里（svg 会变成普通文件，gif 模型看不了动图）
check("收 png/jpeg/webp", ZH.visionAccept().join(",") === "image/png,image/jpeg,image/webp", ZH.visionAccept().join(","));
check("不收 svg", !ZH.visionAccept().includes("image/svg+xml"));
check("不收 gif", !ZH.visionAccept().includes("image/gif"));
check("上限 20MB", ZH.visionMaxBytes() === 20 * 1024 * 1024, String(ZH.visionMaxBytes()));

// 3. 正常返回
const ok = ZH.visionParseSlots('{"画面基础":"4:3横构图，35毫米胶片摄影","人物身份":"一位25岁左右的东亚成年女性","服装":"白色长袖衬衫"}');
check("解析出 3 格", Object.keys(ok.slots || {}).length === 3, JSON.stringify(ok));
check("内容是原样", ok.slots["人物身份"] === "一位25岁左右的东亚成年女性", ok.slots["人物身份"]);

// 4. 宽容：代码块包裹、前后寒暄
const fenced = ZH.visionParseSlots('```json\n{"服装":"白色长袖衬衫"}\n```');
check("代码块包裹能解析", fenced.slots && fenced.slots["服装"] === "白色长袖衬衫", JSON.stringify(fenced));
const chatty = ZH.visionParseSlots('好的，这是结果：{"服装":"白色长袖衬衫"} 希望有帮助');
check("前后寒暄能解析", chatty.slots && chatty.slots["服装"] === "白色长袖衬衫", JSON.stringify(chatty));

// 5. 只认那 10 个键：多余的、写错的、不是字符串的一律丢掉
const dirty = ZH.visionParseSlots('{"服装":"白衬衫","服装穿搭":"裙子","画面基础":123,"场景":"  "}');
check("未知键丢弃", !("服装穿搭" in dirty.slots), JSON.stringify(dirty.slots));
check("非字符串丢弃", !("画面基础" in dirty.slots));
check("空白串丢弃", !("场景" in dirty.slots));

// 6. 一格都没有 = 整次失败，绝不写空结果进去
check("空对象报错", Boolean(ZH.visionParseSlots("{}").error));
check("非 JSON 报错", Boolean(ZH.visionParseSlots("这张图很好看").error));
check("数组报错", Boolean(ZH.visionParseSlots('["服装"]').error));
check("空内容报错", Boolean(ZH.visionParseSlots("").error));
check("null 报错", Boolean(ZH.visionParseSlots(null).error));

// 7. 部分成功可以接受（缺的格留空，不补假值）
const partial = ZH.visionParseSlots('{"服装":"白色长袖衬衫","摄影":"85mm 特写"}');
check("部分成功保留", Object.keys(partial.slots).length === 2, JSON.stringify(partial.slots));
check("缺的格不出现", !("发型" in partial.slots));

// 8. 共用的 JSON 抠取器：拆解那边还得照常工作
check("抠取器认裸对象", ZH.llmExtractJSON('{"a":1}').a === 1);
check("抠取器认代码块", ZH.llmExtractJSON('```json\n{"a":2}\n```').a === 2);
check("抠取器认寒暄", ZH.llmExtractJSON('嗯：{"a":3} 完').a === 3);
check("抠取器不认废话", ZH.llmExtractJSON("没有 JSON") === null);
check("拆解标签解析未被改坏", ZH.llmParseLabels('{"labels":["服装",null]}', 2).labels[1] === null);

// 9. 画幅按真实像素校正：模型说反了也得改回来，别的格不动
check("竖图被说成横幅要改回", ZH.visionFixAspect({ 画面基础: "横幅人像，数码相机拍摄" }, 880, 1184)["画面基础"] === "竖幅人像，数码相机拍摄");
check("横图说成竖幅也要改", ZH.visionFixAspect({ 画面基础: "竖幅，室内写真" }, 1920, 1080)["画面基础"] === "横幅，室内写真");
check("已经写对就不动", ZH.visionFixAspect({ 画面基础: "竖幅人像，胶片质感" }, 880, 1184)["画面基础"] === "竖幅人像，胶片质感");
check("没有画面基础不硬塞", ZH.visionFixAspect({ 服装: "白衬衫" }, 880, 1184)["服装"] === "白衬衫" && !("画面基础" in ZH.visionFixAspect({ 服装: "白衬衫" }, 880, 1184)));
check("宽高缺失就不猜", ZH.visionFixAspect({ 画面基础: "横幅人像" }, 0, 0)["画面基础"] === "横幅人像");
check("只有画幅时保底", ZH.visionFixAspect({ 画面基础: "横幅" }, 880, 1184)["画面基础"] === "竖幅");
// 提示词里已经不提画幅了，模型吐的是纯媒介：补在最前面，别粘成一个词
check("没写画幅也补上", ZH.visionFixAspect({ 画面基础: "数码相机拍摄，室内床边私密氛围写真" }, 880, 1184)["画面基础"] === "竖幅，数码相机拍摄，室内床边私密氛围写真");

// 10. 报告路线（素材详情「读图写词」）：五节报告 + 正向词，一次调用换回
const rp = ZH.reportPrompt(880, 1184);
check("报告提示词含全部五节标题", ZH.reportSections().every((h) => rp.includes(h)));
check("报告提示词要求 JSON 的 report/prompt 两键", rp.includes('"report"') && rp.includes('"prompt"'));
check("报告提示词带真实像素", rp.includes("880×1184"));
check("没有宽高时不硬塞像素", !ZH.reportPrompt(0, 0).includes("×"));
check("报告提示词禁止编造", rp.includes("禁止臆造"));
check("报告提示词带负面词库", rp.includes("水印文字") && rp.includes("媒介错误"));

const goodReport = ZH.reportSections().map((h) => `${h}\n- 内容`).join("\n\n");
const rOk = ZH.reportParse(JSON.stringify({ report: goodReport, prompt: "真人摄影，竖幅 3:4，近景" }));
check("报告解析出两样", rOk.report === goodReport && rOk.prompt === "真人摄影，竖幅 3:4，近景", JSON.stringify(rOk).slice(0, 120));
check("五节齐全时 missing 为空", Array.isArray(rOk.missing) && rOk.missing.length === 0);

const rFenced = ZH.reportParse("```json\n" + JSON.stringify({ report: goodReport, prompt: "p" }) + "\n```");
check("报告解析容忍代码块", rFenced.prompt === "p");

const rChatty = ZH.reportParse('好的：' + JSON.stringify({ report: goodReport, prompt: "p" }) + " 完");
check("报告解析容忍寒暄", rChatty.prompt === "p");

const rNoPrompt = ZH.reportParse(JSON.stringify({ report: goodReport, prompt: "" }));
check("缺正向词算失败", Boolean(rNoPrompt.error), JSON.stringify(rNoPrompt).slice(0, 80));

const rNoReport = ZH.reportParse(JSON.stringify({ report: "", prompt: "p" }));
check("缺报告正文算失败", Boolean(rNoReport.error), JSON.stringify(rNoReport).slice(0, 80));

const rMissing = ZH.reportParse(JSON.stringify({ report: "## 1. 基础判定\n- 内容", prompt: "p" }));
check("缺节不致命，但要报出来", !rMissing.error && rMissing.missing.length === 4, JSON.stringify(rMissing.missing || []));

check("报告解析拒绝数组", Boolean(ZH.reportParse('["x"]').error));
check("报告解析拒绝非 JSON", Boolean(ZH.reportParse("这张图很好看").error));

// 11. 二次校验：拿现有正向词回炉对照原图
const rc = ZH.recheckPrompt("真人摄影，竖幅 3:4，远景");
check("复核提示词带上原提示词", rc.includes("真人摄影，竖幅 3:4，远景"));
check("复核提示词要求 JSON 的 recheck 键", rc.includes('"recheck"'));
check("复核提示词列四个差异类型", ["写错", "漏写", "过多", "判断偏差"].every((w) => rc.includes(w)));
check("复核提示词含重点核对项", rc.includes("左右侧别") && rc.includes("数量") && rc.includes("层次"));
check("复核提示词允许无差异", rc.includes("未发现差异"));

const rcOk = ZH.recheckParse('{"recheck":"| 项目 | 原图实际 | 上一版表述 | 差异 |"}');
check("复核解析出表格", rcOk.recheck.includes("差异"), JSON.stringify(rcOk).slice(0, 80));
check("复核解析容忍代码块", ZH.recheckParse('```json\n{"recheck":"x"}\n```').recheck === "x");
check("复核空结果算失败", Boolean(ZH.recheckParse('{"recheck":""}').error));
check("复核非 JSON 算失败", Boolean(ZH.recheckParse("看起来没问题").error));
check("复核拒绝数组", Boolean(ZH.recheckParse('["x"]').error));

for (const failure of failures) console.log(`✗ ${failure}`);
console.log(`看图写词自检：${failures.length ? "有失败" : "全部通过 ✓"}`);
process.exit(bad === 0 ? 0 : 1);
