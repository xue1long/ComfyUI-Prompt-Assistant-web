// 槽位重抽：算出每格重抽后的请求值与输出，供端到端对照。
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
globalThis.ZH = { T: JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8")) };
require(path.join(root, "src", "rng.js"));
require(path.join(root, "src", "compose.js"));
require(path.join(root, "src", "resolve.js"));
require(path.join(root, "src", "slots.js"));

const g = globalThis.ZH.T.globals;
const slots = ["画面基础", "人物身份", "人物细节", "体型", "发型", "服装", "姿态", "场景", "视觉表现", "摄影"];
const cases = [];
for (const preset of g.PRESET_OPTIONS.slice(0, 2)) {
  for (const slot of slots) {
    // 跨风格：池子最大，最容易看出「别的槽位跟着漂了」
    const scope = g.RANDOM_SCOPES[2];
    const seed = "20240101";
    const density = "标准";
    const requested = {};
    const resolved = globalThis.ZH.resolve(preset, scope, seed, requested);
    const result = globalThis.ZH.rerollSlot({ preset, scope, requested, resolved, slotKey: slot });
    // 重抽落地成显式请求值后，最终输出必须还是这一份请求值解出来的
    const finalResolved = globalThis.ZH.resolve(preset, scope, seed, result.requested);
    const { parts, template } = globalThis.ZH.composeParts(finalResolved, density);
    const structured = globalThis.ZH.assemble(parts, template, null);
    cases.push({
      name: `${preset}|${slot}`,
      preset,
      scope,
      seed,
      density,
      requested: result.requested,
      prompt: globalThis.ZH.joinPrompt("", structured, g.PROMPT_JOIN_POSITIONS[0]),
    });
  }
}

fs.writeFileSync(path.join(root, "tools", "slot_rolls.json"), JSON.stringify(cases, null, 1), "utf8");
console.log("slot rolls:", cases.length);
