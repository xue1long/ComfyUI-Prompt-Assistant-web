// 把 ComfyUI 的 UI 格式工作流（nodes/links）转成 /prompt 用的 API 格式。
// 用法：node tools/workflow_to_api.js <工作流.json> [--base http://127.0.0.1:8188] [--out 输出.json]
// 需要 ComfyUI 在跑：节点的输入名字和控件顺序只有 /object_info 知道。
const fs = require("fs");
const path = require("path");

const WIDGET_TYPES = new Set(["INT", "FLOAT", "STRING", "BOOLEAN"]);

function argsOf(argv) {
  const out = { file: null, base: "http://127.0.0.1:8188", out: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--base") out.base = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else out.file = a;
  }
  return out;
}

async function objectInfo(base) {
  const response = await fetch(`${base.replace(/\/+$/, "")}/object_info`);
  if (!response.ok) throw new Error(`拉不到 /object_info（HTTP ${response.status}）`);
  return response.json();
}

/** UI 格式里 links 是 [link_id, 起点节点, 起点槽位, 终点节点, 终点槽位, 类型]。 */
function linkMap(workflow) {
  const map = new Map();
  for (const link of workflow.links || []) {
    if (!Array.isArray(link) || link.length < 5) continue;
    map.set(`${link[3]}:${link[4]}`, { node: String(link[1]), slot: link[2] });
  }
  return map;
}

function inputDefs(def) {
  const list = [];
  for (const [name, spec] of Object.entries((def.input && def.input.required) || {})) list.push({ name, spec });
  for (const [name, spec] of Object.entries((def.input && def.input.optional) || {})) list.push({ name, spec });
  return list;
}

function isWidget(spec) {
  if (!Array.isArray(spec) || !spec.length) return false;
  if (typeof spec[0] === "string") return WIDGET_TYPES.has(spec[0]);
  return Array.isArray(spec[0]); // COMBO：选项是数组
}

/**
 * 一个节点转成 {id: {class_type, inputs}}。
 * 顺序照 /object_info 的输入顺序走：槽位连了线就用连线，否则按顺序吃 widgets_values。
 */
function convertNode(node, info, links) {
  const def = info[node.type];
  if (!def) throw new Error(`ComfyUI 里没有节点类型「${node.type}」（节点 #${node.id}）`);
  const saved = new Map((node.inputs || []).map((input, index) => [input.name, { ...input, index }]));
  const inputs = {};
  let cursor = 0;
  for (const { name, spec } of inputDefs(def)) {
    const wired = saved.get(name);
    const widget = isWidget(spec);
    // UI 格式里 inputs[].link 存的是连线 id（数字）；null/undefined 才是没连
    if (wired && wired.link !== null && wired.link !== undefined) {
      const link = links.get(`${node.id}:${wired.index}`);
      if (link) {
        inputs[name] = [link.node, link.slot];
        continue;
      }
    }
    if (!widget) continue; // 没连线的纯槽位：API 里省略
    if (cursor >= (node.widgets_values || []).length) {
      throw new Error(`节点 #${node.id}「${node.type}」的 widgets_values 不够填 ${name}`);
    }
    inputs[name] = node.widgets_values[cursor++];
  }
  const extra = (node.widgets_values || []).length - cursor;
  if (extra > 0) {
    // UI 里有些控件 /object_info 不会列（比如 LoadImage 的上传按钮），留着不影响提交
    console.error(`注意：节点 #${node.id}「${node.type}」多出 ${extra} 个控件值（前端专有控件），已忽略`);
  }
  return { class_type: node.type, inputs };
}

async function main() {
  const opts = argsOf(process.argv);
  if (!opts.file) throw new Error("用法：node tools/workflow_to_api.js <工作流.json> [--out 输出.json]");
  const workflow = JSON.parse(fs.readFileSync(path.resolve(opts.file), "utf8"));
  if (!Array.isArray(workflow.nodes)) throw new Error("这份已经是 API 格式（没有 nodes 数组），不用转");
  const info = await objectInfo(opts.base);
  const links = linkMap(workflow);

  const graph = {};
  for (const node of workflow.nodes) {
    if (node.mode === 2 || node.mode === 4) continue; // 静音/旁路的节点 ComfyUI 也不提交
    const type = String(node.type || "");
    if (type === "Reroute" || type === "PrimitiveNode" || type === "Note" || type === "MarkdownNote") continue;
    graph[String(node.id)] = convertNode(node, info, links);
  }
  const text = `${JSON.stringify(graph, null, 2)}\n`;
  if (opts.out) {
    fs.writeFileSync(path.resolve(opts.out), text, "utf8");
    console.log(`wrote ${opts.out}（${Object.keys(graph).length} 个节点）`);
  } else {
    process.stdout.write(text);
  }
}

main().catch((error) => {
  console.error(`转换失败：${error.message}`);
  process.exit(1);
});
