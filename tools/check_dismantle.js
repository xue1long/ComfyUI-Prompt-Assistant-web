// 提示词拆解的自检：三层判定 + 不硬塞 + 不吃标点。跑法：node tools/check_dismantle.js
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const T = JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8"));
globalThis.ZH = { T };
require(path.join(root, "src", "compose.js"));
require(path.join(root, "src", "slots.js"));
require(path.join(root, "src", "dismantle.js"));

// 词库自己生成的一段真实提示词（改成自由文本就看不出词库命中的上限问题了）
const sample = "4:3横构图，35毫米胶片摄影，真实摄影风格的明治雅致庭院写真。一位25岁左右的东亚成年女性，脸型为标准鹅蛋脸，轮廓为下颌线柔和，眼型为杏仁眼，瞳色为深棕色，眼睑为自然双眼皮，肤色为暖白肤色，肤质为自然细腻，妆容为清透裸粉妆，身形为自然匀称，身量为中等身量，线条重点为肩颈线条舒展；发型为深棕黑色及胸长发，发丝呈柔和微卷，头发自然披散，额前为轻薄空气刘海，佩戴浅草色编织草帽；白色轻薄长袖衬衫，敞开至腰部，面料带细微褶皱，内搭黑色蕾丝边内裤。。人物在枝叶下短暂停留，侧身站立，左侧三分之二身，右腿承重，双肩放松平稳，抱花束并扶帽檐，一腿轻微屈膝，向右回眸，柔和看向镜头，温柔浅笑。场景位于夏日庭院，夏日午后，湿润夏日，嫩绿枫叶前景，高亮庭院绿景背景，保留浓密枝叶、白色小雏菊、浅色石板路。叶隙阳光从左后方照亮面部与肩颈，呈现斑驳光影与枝叶投影；薄荷绿与白主配色，轻微偏暖，低反差；胶片柔度、轻微溢光、细微颗粒。胸部以上近景，中央偏右，85mm镜头，平视机位，前景虚化，对焦双眼与面部。";

let bad = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) return;
  bad += 1;
  failures.push(`${label}${detail ? `：${detail}` : ""}`);
}

const result = ZH.dismantle(sample);

// 1. 词库原生的句子应该几乎全被认出来
check("未归类不超过 8 句", result.unmatched.length <= 8, `实际 ${result.unmatched.length} 句：${result.unmatched.join(" | ")}`);
check("反模板命中 > 0", result.stats.reverse > 0, JSON.stringify(result.stats));
check("填出至少 8 格", Object.keys(result.slots).length >= 8, Object.keys(result.slots).join("、"));

// 2. 关键格不能空（服装曾是最弱的一格）
check("服装格有内容", Boolean(result.slots.服装), JSON.stringify(result.slots.服装));
check("服装认得出衬衫", String(result.slots.服装).includes("衬衫"), String(result.slots.服装));
check("摄影格有内容", Boolean(result.slots.摄影), JSON.stringify(result.slots.摄影));
check("场景格有内容", Boolean(result.slots.场景), JSON.stringify(result.slots.场景));
check("人物细节认得脸型", String(result.slots.人物细节).includes("鹅蛋脸"), String(result.slots.人物细节));

// 3. 槽位文本不带标点（组句时模板自己会加，带着会拼出「，。」）
for (const [key, text] of Object.entries(result.slots)) {
  check(`${key} 不以标点结尾`, !/[，,。；;、]$/.test(text), text);
  check(`${key} 不含空串`, !text.includes("，，"), text);
}

// 4. 认不出的绝不硬塞
const garbage = ZH.dismantle("今天下午三点开会，记得带上合同和发票");
check("无关文本全部未归类", Object.keys(garbage.slots).length === 0, Object.keys(garbage.slots).join("、"));
check("无关文本留在未归类", garbage.unmatched.length === 2, String(garbage.unmatched.length));

// 5. 半个字都不许丢：所有句子要么进格子，要么进未归类
const clauseCount = sample.split(/[，,。；;、\n\r]+/).map((s) => s.trim()).filter(Boolean).length;
const kept = Object.values(result.slots).join("，").split("，").length + result.unmatched.length;
check("句子数守恒", kept === clauseCount, `${kept} vs ${clauseCount}`);

// 6. 结果统计那句话：面板与素材详情共用，模型版（stats 只有 model/none）不许漏出 undefined
const ruleLine = ZH.dismantleSummary(result, "");
check("规则版统计带四层命中数", ruleLine.includes("反模板") && !ruleLine.includes("undefined"), ruleLine);
const modelLine = ZH.dismantleSummary({ slots: { 服装: "白衬衫" }, unmatched: ["一句"], stats: { model: 2, none: 1 } }, "");
check("模型版统计不冒充规则版", modelLine.startsWith("模型拆出 1 格") && !modelLine.includes("undefined"), modelLine);
const emptyLine = ZH.dismantleSummary({ slots: {}, unmatched: ["甲", "乙"], stats: { reverse: 0, value: 0, field: 0, keyword: 0, none: 2 } }, "");
check("空格也要说清楚", emptyLine.includes("一句都没认出来"), emptyLine);
check("退回提示拼在最前面", ZH.dismantleSummary(result, "模型没成功（x），已按规则拆。").startsWith("模型没成功（x）"), "前缀丢了");

for (const failure of failures) console.log(`✗ ${failure}`);
console.log(
  `拆解自检：${Object.keys(result.slots).length} 格 / 未归类 ${result.unmatched.length} 句 · ` +
  `反模板 ${result.stats.reverse} 词库 ${result.stats.value} 字段名 ${result.stats.field} 关键词 ${result.stats.keyword}`
);
console.log(bad === 0 ? "全部通过 ✓" : `${bad} 条不通过 ✗`);
process.exit(bad === 0 ? 0 : 1);
