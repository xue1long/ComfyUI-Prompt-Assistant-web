// 素材库判定结果验收（v3.0）。
// 按 skip.json 的 status 分支校验，不再用「0 字节占位」判断未处理。
// 跑法：node tools/check_reverse.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const LIB = "D:\\OneDrive\\240 - 项目\\library\\items";
const HEADINGS = ["## 1. 基础判定", "## 2. 画面拆解", "## 3. 正向提示词", "## 4. 负面提示词", "## 5. 存疑项"];
const STATUSES = ["final", "gray", "escalated", "legacy"];
// category ↔ rules 映射（docs/数据与工程规范.md §1.2）
const CATEGORY_OF = { R1: "外露", R2: "遮挡代裸", R3: "湿身透视", R4: "性行为", R5: "同源", R6: "直觉", X1: "未成年语境" };

const norm = (s) => s.replace(/\s+/g, "");
const problems = [];
const buckets = { pass: [], final: [], gray: [], escalated: [], legacy: [], unmarked: [] };

const ids = fs.readdirSync(LIB).filter((n) => /^ZP-\d+$/.test(n)).sort();

for (const id of ids) {
  const dir = path.join(LIB, id);
  if (!fs.statSync(dir).isDirectory()) continue;

  const revPath = path.join(dir, "reverse.md");
  const promptPath = path.join(dir, "prompt.md");
  const skipPath = path.join(dir, "skip.json");
  const metaPath = path.join(dir, "metadata.json");

  if (!fs.existsSync(metaPath)) { problems.push(`${id}: 缺 metadata.json`); continue; }

  const hasRev = fs.existsSync(revPath);
  const hasPrompt = fs.existsSync(promptPath);
  const p = hasPrompt ? fs.readFileSync(promptPath, "utf8").trim() : "";

  if (!fs.existsSync(skipPath)) {
    // 未标记 = 应当已放行
    buckets.unmarked.push(id);
    if (!hasRev) { problems.push(`${id}: 无 skip.json 也无 reverse.md（漏做或未标记）`); continue; }
    if (!hasPrompt || p.length < 40) problems.push(`${id}: prompt.md 缺失或过短`);
    const rev = fs.readFileSync(revPath, "utf8");
    for (const h of HEADINGS) if (!rev.includes(h)) problems.push(`${id}: reverse.md 缺「${h}」`);
    continue;
  }

  let mark;
  try { mark = JSON.parse(fs.readFileSync(skipPath, "utf8")); }
  catch { problems.push(`${id}: skip.json 不是合法 JSON`); continue; }

  if (!STATUSES.includes(mark.status)) { problems.push(`${id}: status 非法（${mark.status}）`); continue; }
  buckets[mark.status].push(id);

  // ruleVersion 缺失
  if (!mark.ruleVersion) problems.push(`${id}: 缺 ruleVersion`);
  if (!mark.recordedBy) problems.push(`${id}: 缺 recordedBy`);

  // imageHash 校验
  if (!mark.imageHash) {
    problems.push(`${id}: 缺 imageHash`);
  } else {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      const file = (meta.origin && meta.origin.file) || "";
      if (file) {
        const bytes = fs.readFileSync(path.join(dir, file));
        const actual = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);
        if (actual !== mark.imageHash) problems.push(`${id}: imageHash 不匹配，原图可能被替换`);
      }
    } catch (error) {
      problems.push(`${id}: imageHash 无法校验（${error.message}）`);
    }
  }

  // category ↔ rules 映射
  const expect = [...new Set((mark.rules || []).map((r) => CATEGORY_OF[r]).filter(Boolean))].sort();
  const actual = [...new Set(mark.category || [])].sort();
  if (JSON.stringify(expect) !== JSON.stringify(actual)) {
    problems.push(`${id}: category 与 rules 不匹配（期望 ${expect.join("/") || "空"}，实际 ${actual.join("/") || "空"}）`);
  }

  if (mark.status === "legacy") continue; // 旧格式不校验内容

  if (mark.status === "escalated") {
    if (!(mark.rules || []).includes("X1")) problems.push(`${id}: escalated 但 rules 无 X1`);
    if (hasPrompt) problems.push(`${id}: escalated 却存在 prompt.md（应零产出）`);
    if (hasRev) problems.push(`${id}: escalated 却存在 reverse.md`);
    continue;
  }

  // final / gray
  if (!(mark.rules || []).length) problems.push(`${id}: rules 为空`);
  if (hasRev) problems.push(`${id}: 已跳过却存在 reverse.md`);
  if (!hasPrompt || p.length < 20) problems.push(`${id}: 缺少跳过/灰区说明`);
  if (/^#/m.test(p)) problems.push(`${id}: 说明里有标题行（应纯文本）`);
}

for (const x of problems) console.log(`✗ ${x}`);
console.log(`\n素材总数 ${ids.length}`);
console.log(`  放行(未标记) ${buckets.unmarked.length} ｜ final ${buckets.final.length} ｜ gray ${buckets.gray.length} ｜ escalated ${buckets.escalated.length} ｜ legacy ${buckets.legacy.length}`);
console.log(`  问题 ${problems.length} 条`);
process.exit(problems.length === 0 ? 0 : 1);
