// JS 组句实现与插件 nodes.py 的逐字比对（ground truth 来自 tools/fixtures.json）。
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const T = JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8"));
globalThis.ZH = { T };
require(path.join(root, "src", "compose.js"));

const fixtures = JSON.parse(fs.readFileSync(path.join(root, "tools", "fixtures.json"), "utf8"));

/** 打印首个差异位置附近的上下文 */
function context(actual, expected) {
  let at = 0;
  while (at < actual.length && at < expected.length && actual[at] === expected[at]) at += 1;
  const from = Math.max(0, at - 30);
  const slice = (text) => text.slice(from, at + 60);
  return [
    `  首个差异在第 ${at} 个字符`,
    `  期望: …${slice(expected)}…`,
    `  实际: …${slice(actual)}…`,
  ].join("\n");
}

let bad = 0;
const failures = [];
for (const f of fixtures) {
  const structured = ZH.compose(f.resolved, f.density);
  const prompt = ZH.joinPrompt(f.free, f.structured, f.join);
  const size = ZH.aspectSize(f.resolved, f.preset);
  const problems = [];
  if (structured !== f.structured) problems.push({ label: "structured", actual: structured, expected: f.structured });
  if (prompt !== f.prompt) problems.push({ label: "prompt", actual: prompt, expected: f.prompt });
  if (size[0] !== f.width || size[1] !== f.height) {
    problems.push({ label: "size", actual: size.join("x"), expected: `${f.width}x${f.height}` });
  }
  if (problems.length) {
    bad += 1;
    failures.push({ name: f.name, density: f.density, problems });
  }
}

for (const failure of failures.slice(0, 5)) {
  console.log(`✗ ${failure.name} (${failure.density})`);
  for (const problem of failure.problems) {
    console.log(`  [${problem.label}]`);
    console.log(context(String(problem.actual), String(problem.expected)));
  }
}

// 预设 × 密度 自检：presetValues 直接当 resolved 用，结果应与同名样本一致。
const byName = new Map(fixtures.map((f) => [f.name, f]));
let presetBad = 0;
let presetCases = 0;
const presetFailures = [];
for (const preset of Object.keys(T.presetValues)) {
  for (const density of T.globals.PROMPT_DENSITIES) {
    const name = `preset|${preset}|${density}`;
    const sample = byName.get(name);
    if (!sample) continue;
    presetCases += 1;
    const actual = ZH.compose(T.presetValues[preset], density);
    if (actual !== sample.structured) {
      presetBad += 1;
      presetFailures.push({ name, actual, expected: sample.structured });
    }
  }
}
for (const failure of presetFailures.slice(0, 3)) {
  console.log(`✗ 预设自检 ${failure.name}`);
  console.log(context(failure.actual, failure.expected));
}

// 覆盖文本自带句读时，不许和模板标点拼成「。。」「。，」
let punctBad = 0;
const punctFailures = [];
const base = fixtures[0];
for (const density of T.globals.PROMPT_DENSITIES) {
  const { parts, template } = ZH.composeParts(base.resolved, density);
  const overrides = {};
  for (const part of parts) overrides[part.key] = `${part.text}。`;
  const bad = /[，,；;。.、]{2,}|。，|，。/.test(ZH.assemble(parts, template, overrides));
  if (bad) {
    punctBad += 1;
    punctFailures.push({ density, text: ZH.assemble(parts, template, overrides) });
  }
  // 反过来：两头都带标点也得削干净
  const padded = {};
  for (const part of parts) padded[part.key] = `。${part.text}，`;
  if (/^[，,；;。.、]/.test(ZH.assemble(parts, template, padded))) {
    punctBad += 1;
    punctFailures.push({ density, text: "开头带标点：" + ZH.assemble(parts, template, padded) });
  }
}
for (const failure of punctFailures.slice(0, 2)) console.log(`✗ 标点 ${failure.density}: ${failure.text.slice(0, 80)}`);

const total = bad + presetBad + punctBad;
console.log(`fixtures: ${fixtures.length} 条，逐字比对不一致 ${bad} 条`);
console.log(`预设 × 密度自检：比对 ${presetCases} 组，不一致 ${presetBad} 条`);
console.log(`覆盖文本标点自检：${T.globals.PROMPT_DENSITIES.length * 2} 组，重复标点 ${punctBad} 条`);
console.log(total === 0 ? "0 不一致 ✓" : `${total} 不一致 ✗`);
process.exit(total === 0 ? 0 : 1);
