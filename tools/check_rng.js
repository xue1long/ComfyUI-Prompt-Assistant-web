// JS 版 RNG 与 CPython random.Random 的逐位比对。
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
require(path.join(root, "src", "rng.js"));

const cases = JSON.parse(fs.readFileSync(path.join(root, "tools", "rng_fixtures.json"), "utf8"));
const pool = Array.from({ length: 37 }, (_, i) => `opt${i}`);

let bad = 0;
for (const c of cases) {
  const rng = globalThis.ZH.rng(c.seed);
  const bits32 = [];
  for (let i = 0; i < c.bits32.length; i++) bits32.push(String(rng.getrandbits(32)));
  const bits = {};
  for (const k of Object.keys(c.bits)) {
    const vals = [];
    for (let i = 0; i < c.bits[k].length; i++) vals.push(String(rng.getrandbits(Number(k))));
    bits[k] = vals;
  }
  const choices = [];
  for (let i = 0; i < c.choices.length; i++) choices.push(rng.choice(pool));
  const below = {};
  for (const n of Object.keys(c.below)) below[n] = String(rng.randbelow(Number(n)));

  const diffs = [];
  if (JSON.stringify(bits32) !== JSON.stringify(c.bits32)) diffs.push("bits32");
  for (const k of Object.keys(c.bits)) {
    if (JSON.stringify(bits[k]) !== JSON.stringify(c.bits[k])) diffs.push(`bits${k}`);
  }
  if (JSON.stringify(choices) !== JSON.stringify(c.choices)) diffs.push("choices");
  if (JSON.stringify(below) !== JSON.stringify(c.below)) diffs.push("below");
  if (diffs.length) {
    bad += 1;
    console.log(`seed ${c.seed}: 不一致 -> ${diffs.join(", ")}`);
    for (const k of Object.keys(c.bits)) {
      if (JSON.stringify(bits[k]) !== JSON.stringify(c.bits[k])) {
        console.log(`  k=${k} py ${c.bits[k].slice(0, 2)} js ${bits[k].slice(0, 2)}`);
      }
    }
  }
}
console.log(bad === 0 ? "RNG 与 CPython 完全一致 ✓" : `RNG 不一致 ${bad} 个种子`);
process.exit(bad === 0 ? 0 : 1);
