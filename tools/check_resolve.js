/**
 * 校验 src/resolve.js 与插件 nodes.resolve_fields 是否逐字一致。
 *
 * 用法：
 *   node tools/check_resolve.js
 *
 * 退出码 0 表示全部一致。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

globalThis.ZH = { T: require(path.join(ROOT, "data", "plugin_tables.json")) };
require(path.join(ROOT, "src", "rng.js"));
require(path.join(ROOT, "src", "resolve.js"));

// 种子可能是 2**64-1 这类超出 double 精度的整数，用 JSON.parse 的 source 回调还原成 BigInt。
const fixtures = JSON.parse(
  fs.readFileSync(path.join(ROOT, "tools", "fixtures.json"), "utf8"),
  function (key, value, context) {
    if (context && typeof context.source === "string" && /^-?\d{16,}$/.test(context.source)) {
      return BigInt(context.source);
    }
    return value;
  }
);

function diffKeys(expected, actual) {
  const diffs = [];
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const key of keys) {
    const hasExpected = Object.prototype.hasOwnProperty.call(expected, key);
    const hasActual = Object.prototype.hasOwnProperty.call(actual, key);
    if (!hasExpected) {
      diffs.push(`多余字段 ${key}=${JSON.stringify(actual[key])}`);
    } else if (!hasActual) {
      diffs.push(`缺少字段 ${key}=${JSON.stringify(expected[key])}`);
    } else if (actual[key] !== expected[key]) {
      diffs.push(`${key}: 期望 ${JSON.stringify(expected[key])} 实际 ${JSON.stringify(actual[key])}`);
    }
  }
  return diffs;
}

let mismatched = 0;
const samples = [];
let nonDeterministic = 0;

for (const fixture of fixtures) {
  const actual = ZH.resolve(fixture.preset, fixture.scope, fixture.seed, fixture.requested);
  const diffs = diffKeys(fixture.resolved, actual);
  if (diffs.length) {
    mismatched += 1;
    if (samples.length < 5) {
      samples.push({ name: fixture.name, preset: fixture.preset, scope: fixture.scope, seed: String(fixture.seed), diffs });
    }
  }

  const again = ZH.resolve(fixture.preset, fixture.scope, fixture.seed, fixture.requested);
  if (JSON.stringify(again) !== JSON.stringify(actual)) {
    nonDeterministic += 1;
    if (samples.length < 5) samples.push({ name: fixture.name, diffs: ["两次调用结果不一致"] });
  }
}

console.log(`样本 ${fixtures.length} 条`);
console.log(`不一致 ${mismatched} 条`);
console.log(`不确定性 ${nonDeterministic} 条`);
for (const sample of samples) {
  console.log(`--- ${sample.name} (${sample.preset} | ${sample.scope} | seed=${sample.seed})`);
  for (const diff of sample.diffs.slice(0, 12)) console.log(`    ${diff}`);
  if (sample.diffs.length > 12) console.log(`    ...共 ${sample.diffs.length} 处差异`);
}

if (mismatched === 0 && nonDeterministic === 0) {
  console.log("0 不一致");
  process.exit(0);
}
process.exit(1);
