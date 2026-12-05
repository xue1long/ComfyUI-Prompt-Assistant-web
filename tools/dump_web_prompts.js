// 用网页版 JS 跑一遍 fixtures，输出 prompts 供对照。
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
globalThis.ZH = { T: JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8")) };
require(path.join(root, "src", "rng.js"));
require(path.join(root, "src", "compose.js"));
require(path.join(root, "src", "resolve.js"));

const fixtures = JSON.parse(
  fs.readFileSync(path.join(root, "tools", "fixtures.json"), "utf8"),
  // 种子可能是 2**64-1 这类超出 double 精度的整数，还原成 BigInt
  function (key, value, context) {
    if (context && typeof context.source === "string" && /^-?\d{16,}$/.test(context.source)) {
      return BigInt(context.source);
    }
    return value;
  }
);
const out = fixtures.map((f) => {
  const resolved = globalThis.ZH.resolve(f.preset, f.scope, f.seed, { ...f.requested });
  const structured = globalThis.ZH.compose(resolved, f.density);
  const size = globalThis.ZH.aspectSize(resolved, f.preset);
  return {
    name: f.name,
    prompt: globalThis.ZH.joinPrompt(f.free, structured, f.join),
    width: size[0],
    height: size[1],
  };
});

fs.writeFileSync(path.join(root, "tools", "web_prompts.json"), JSON.stringify(out, null, 1), "utf8");
console.log("web prompts:", out.length);
