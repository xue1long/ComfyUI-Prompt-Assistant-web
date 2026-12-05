/**
 * 生成提示词变体：预设「日系咖啡馆暖调近景人像」+ 全局动作链池的前 15 条。
 *
 * 用法：node tools/make_variants.js
 * 产出：variants/<name>.json（一个变体一个文件）
 *
 * shortcut: 动作链取自全局池，会带进不属于本场景的道具与站位。
 * 例如「门框折扇硬闪站姿」给咖啡馆带来了折扇与高跟鞋，「沙发前倾坐姿」换了沙发。
 * 出图实测（首批 15 张）就是这个表现。要按场景筛动作链，得给动作链打场景标签，
 * 等评分表攒够证据再做，别凭感觉筛。
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
globalThis.ZH = { T: JSON.parse(fs.readFileSync(path.join(ROOT, "data", "plugin_tables.json"), "utf8")) };
require(path.join(ROOT, "src", "rng.js"));
require(path.join(ROOT, "src", "compose.js"));
require(path.join(ROOT, "src", "resolve.js"));

const PRESET = "日系咖啡馆暖调近景人像";
const SCOPE = "局部微调（动作、表情、色彩、质感）";
const DENSITY = "标准";
const COUNT = 15;
const BASE_SEED = 1001;

const POSE_FIELDS = ZH.T.globals.POSE_OUTPUT_FIELDS;
const bundles = ZH.T.globals.POSE_BUNDLES.slice(0, COUNT);
if (bundles.length < COUNT) throw new Error(`动作链池只有 ${bundles.length} 条`);

const outDir = path.join(ROOT, "variants");
fs.mkdirSync(outDir, { recursive: true });

const created_at = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD（本地时区）
const seen = new Set();
const written = [];

bundles.forEach((bundle, index) => {
  const name = `cafe-${String(index + 1).padStart(2, "0")}`;
  const seed = String(BASE_SEED + index);

  // 只有姿态十个字段被换掉，其余字段保持预设（不标「随机抽取」，就不会被种子带着走）。
  const requested = {};
  POSE_FIELDS.forEach((field) => {
    requested[field] = bundle[field];
  });

  const resolved = ZH.resolve(PRESET, SCOPE, seed, requested);
  POSE_FIELDS.forEach((field) => {
    if (resolved[field] !== requested[field]) {
      throw new Error(`${name}: 字段 ${field} 解析成 ${resolved[field]}，与请求 ${requested[field]} 不一致`);
    }
  });

  const prompt = ZH.compose(resolved, DENSITY);
  if (seen.has(prompt)) throw new Error(`${name}: 提示词与前面的变体重复`);
  seen.add(prompt);

  const [width, height] = ZH.aspectSize(resolved, PRESET);
  const fields = {};
  POSE_FIELDS.forEach((field) => {
    fields[field] = resolved[field];
  });

  const variant = {
    name,
    label: bundle.label,
    created_at,
    preset: PRESET,
    scope: SCOPE,
    seed,
    density: DENSITY,
    fields,
    prompt,
    params: {
      model: "Z-image_🔥NSFW🔥_v2_fp8.safetensors",
      steps: 8,
      cfg: JSON.rawJSON("1.0"), // 保持字面量 1.0，不被 JSON.stringify 压成 1
      sampler: "euler_ancestral",
      scheduler: "beta",
      seed: BASE_SEED + index,
      width,
      height,
    },
    tags: ["咖啡馆", "首批15张"],
  };

  fs.writeFileSync(path.join(outDir, `${name}.json`), `${JSON.stringify(variant, null, 2)}\n`, "utf8");
  written.push(variant);
});

console.log(`变体 ${written.length} 条 → ${outDir}`);
written.forEach((v) => console.log(`  ${v.name}  ${v.label}  ${v.params.width}x${v.params.height}  seed=${v.seed}`));
