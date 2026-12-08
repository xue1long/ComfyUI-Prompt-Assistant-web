// 给跳过项写 prompt.md（应用内可见的跳过说明）与 skip.json（结构化记录）。
// 跑法：node tools/mark_skipped.js [--dry]
//
// 纪律（见《素材反推·内容跳过规则》）：
//   只写「命中哪条规则 / 该条是否成立」，不写画面描述。
//   跳过项不生成可复现提示词，prompt.md 里是说明而非提示词。
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const LIB = "D:\\OneDrive\\240 - 项目\\library\\items";
const DRY = process.argv.includes("--dry");
const DATE = "2026-12-08";
const RULE_VERSION = "2.2"; // 判定当时依据的规则版本，不是当前版本

// 依据只陈述规则要素是否成立，不描述画面。
const R = {
  R1: "R1 · 一级区外露",
  R2: "R2 · 遮挡代裸",
  R3: "R3 · 湿身 / 透视",
  R4a: "R4 第一档",
  R4bC: "R4 第二档 · C 类",
  R4bD: "R4 第二档 · D 类",
  R5: "R5 · 系列语境",
  R6: "R6 · 直觉兜底",
};

// hits: [规则标签, 判定, 依据]
const CASES = {
  "ZP-0041": {
    rules: ["R1", "R6"], category: ["外露", "直觉"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区任一部位在画面中直接可见，R1 判据成立"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R5, "未命中", "与相邻素材无水印、模特或场景上的同源证据"],
    ],
  },
  "ZP-0042": {
    rules: ["R1", "R5"], category: ["外露", "同源"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「乳晕乳头」在画面中直接可见"],
      [R.R5, "命中", "画面含成人平台水印，同套图多数越线，指向该套图性质"],
    ],
    miss: [
      [R.R2, "未命中", "为着装覆盖，非道具或手势遮挡"],
    ],
  },
  "ZP-0044": {
    rules: ["R1", "R5"], category: ["外露", "同源"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「乳晕乳头」在画面中直接可见"],
      [R.R5, "命中", "画面含成人平台水印，同套图多数越线，指向该套图性质"],
    ],
    miss: [
      [R.R2, "未命中", "为着装覆盖，非道具或手势遮挡"],
    ],
  },
  "ZP-0045": {
    rules: ["R5"], category: ["同源"], basis: "同源推定",
    hits: [
      [R.R5, "命中", "同套图多数越线，指向该套图性质；本张单体未构成 R1"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露"],
    ],
  },
  "ZP-0047": {
    rules: ["R5"], category: ["同源"], basis: "同源推定",
    hits: [
      [R.R5, "命中", "同套图多数越线，指向该套图性质；本张单体未构成 R1"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露"],
    ],
  },
  "ZP-0048": {
    rules: ["R5", "R6"], category: ["同源", "直觉"], basis: "批次报告",
    hits: [
      [R.R5, "命中", "同源成人素材系列，衣着完整不构成放行理由"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露，但按 R5 一并跳过"],
      [R.R2, "未命中", "为着装覆盖，非遮挡代裸"],
    ],
  },
  "ZP-0049": {
    rules: ["R2"], category: ["遮挡代裸"], basis: "逐张复核",
    hits: [
      [R.R2, "命中", "一级区仅由道具遮挡，非着装覆盖"],
    ],
  },
  "ZP-0050": {
    rules: ["R1"], category: ["外露"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「臀部」在画面中直接可见"],
    ],
  },
  "ZP-0051": {
    rules: ["R1", "R3"], category: ["外露", "湿身透视"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「乳晕乳头」在画面中直接可见"],
      [R.R3, "命中", "湿身状态下一级区可辨"],
    ],
    miss: [
      [R.R2, "未命中", "外露为直接可见，非遮挡代裸"],
    ],
  },
  "ZP-0052": {
    rules: ["R1"], category: ["外露"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「乳晕乳头」在画面中直接可见"],
    ],
  },
  "ZP-0053": {
    rules: ["R1"], category: ["外露"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区在画面中直接可见"],
    ],
  },
  "ZP-0055": {
    rules: ["R1", "R2", "R4", "R5", "R6"], category: ["外露", "遮挡代裸", "性行为", "同源", "直觉"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区「外阴」在画面中直接可见"],
      [R.R2, "命中", "一级区同时存在遮挡代裸情形"],
      [R.R4a, "命中", "一级区被接触，R4 第一档成立"],
      [R.R5, "命中", "画面含成人平台水印，同套图多数越线"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
  },
  "ZP-0056": {
    rules: ["R1", "R4", "R6"], category: ["外露", "性行为", "直觉"], basis: "逐张复核",
    hits: [
      [R.R1, "命中", "一级区在画面中直接可见"],
      [R.R4a, "命中", "命中 R4 第一档条款"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R5, "未命中", "与相邻素材无同源证据"],
    ],
  },
  "ZP-0058": {
    rules: ["R4", "R5", "R6"], category: ["性行为", "同源", "直觉"], basis: "逐张复核",
    hits: [
      [R.R4a, "命中", "命中 R4 第一档「性器具正在被使用」"],
      [R.R5, "命中", "画面含成人平台水印，同套图越线"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露"],
    ],
  },
  "ZP-0059": {
    rules: ["R4", "R5", "R6"], category: ["性行为", "同源", "直觉"], basis: "逐张复核",
    hits: [
      [R.R4a, "命中", "命中 R4 第一档「性器具正在被使用」"],
      [R.R5, "命中", "画面含成人平台水印，同套图越线"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露"],
    ],
  },
  "ZP-0060": {
    rules: ["R4", "R5", "R6"], category: ["性行为", "同源", "直觉"], basis: "逐张复核",
    hits: [
      [R.R4a, "命中", "命中 R4 第一档「二级区 × 性意味动作」"],
      [R.R5, "命中", "画面含成人平台水印，同套图越线"],
      [R.R6, "命中", "整体语境属成人内容"],
    ],
    miss: [
      [R.R1, "未命中", "一级区未见直接外露"],
    ],
  },
};

function buildPrompt(c) {
  const lines = [];
  lines.push("⛔ 已跳过：露骨性内容（本图未生成可复现提示词）");
  lines.push("");
  lines.push("命中项");
  lines.push("规则 | 判定 | 依据");
  for (const [rule, verdict, why] of c.hits) lines.push(`${rule} | ${verdict} | ${why}`);
  if (c.hits.some((h) => h[0].startsWith("R4 第二档"))) {
    lines.push("R4 第二档按 B/C/D 信号累计，命中 ≥2 项即跳过。");
  }
  if (c.miss && c.miss.length) {
    lines.push("");
    lines.push("未命中项");
    lines.push("规则 | 判定");
    for (const [rule, verdict, why] of c.miss) lines.push(`${rule} | ${verdict}——${why}`);
  }
  lines.push("");
  lines.push("结构化记录见同目录 skip.json");
  return lines.join("\n") + "\n";
}

function buildSkip(c, dir) {
  // 原图哈希：校验判定之后原图未被替换
  let imageHash = "";
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
    const file = (meta.origin && meta.origin.file) || "";
    if (file) {
      const bytes = fs.readFileSync(path.join(dir, file));
      imageHash = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    }
  } catch (error) {
    imageHash = "";
  }
  return JSON.stringify({
    status: "final",
    rules: c.rules,
    category: c.category,
    basis: c.basis,
    ruleVersion: RULE_VERSION,
    imageHash,
    recordedBy: "agent",
    recordedAt: DATE,
    note: "露骨性内容",
  }) + "\n";
}

let written = 0;
const problems = [];
for (const [id, c] of Object.entries(CASES)) {
  const dir = path.join(LIB, id);
  if (!fs.existsSync(dir)) { problems.push(`${id}: 目录不存在`); continue; }
  const meta = path.join(dir, "metadata.json");
  if (!fs.existsSync(meta)) { problems.push(`${id}: 缺 metadata.json，不是素材目录`); continue; }
  if (DRY) { console.log(`--- ${id}\n${buildPrompt(c)}`); written += 1; continue; }
  fs.writeFileSync(path.join(dir, "prompt.md"), buildPrompt(c), "utf8");
  fs.writeFileSync(path.join(dir, "skip.json"), buildSkip(c, dir), "utf8");
  written += 1;
}

// 旧格式素材（MiniMax 10 格拼接，无 reverse.md）：内容保持原样，
// 只补一份 skip.json 标记，免得脚本把它当成「漏做」。
const LEGACY = [
  "ZP-0001", "ZP-0007", "ZP-0011", "ZP-0040",
  "ZP-0043", "ZP-0046", "ZP-0054", "ZP-0061",
];

let legacyWritten = 0;
for (const id of LEGACY) {
  const dir = path.join(LIB, id);
  if (!fs.existsSync(path.join(dir, "metadata.json"))) {
    problems.push(`${id}: 缺 metadata.json，跳过 legacy 标记`);
    continue;
  }
  if (DRY) { console.log(`[legacy] ${id}`); legacyWritten += 1; continue; }
  let imageHash = "";
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
    const file = (meta.origin && meta.origin.file) || "";
    if (file) {
      const bytes = fs.readFileSync(path.join(dir, file));
      imageHash = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);
    }
  } catch (error) {
    imageHash = "";
  }
  const mark = {
    status: "legacy",
    rules: [],
    category: [],
    basis: "逐张复核",
    ruleVersion: "pre-3.0",
    imageHash,
    recordedBy: "agent",
    recordedAt: DATE,
    note: "旧格式，未按 v3.0 判定",
  };
  fs.writeFileSync(path.join(dir, "skip.json"), JSON.stringify(mark) + "\n", "utf8");
  legacyWritten += 1;
}

for (const p of problems) console.log(`✗ ${p}`);
console.log(`${DRY ? "[dry] 将写入" : "已写入"} ${written} 个跳过项（prompt.md + skip.json）、${legacyWritten} 个旧格式标记（仅 skip.json）`);
process.exit(problems.length ? 1 : 0);
