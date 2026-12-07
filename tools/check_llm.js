// 模型接入的自检：URL 拼接、模型清单解析、标签校验、合并。跑法：node tools/check_llm.js
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const T = JSON.parse(fs.readFileSync(path.join(root, "data", "plugin_tables.json"), "utf8"));
globalThis.ZH = { T };
require(path.join(root, "src", "compose.js"));
require(path.join(root, "src", "slots.js"));
require(path.join(root, "src", "dismantle.js"));
require(path.join(root, "src", "llm.js"));

let bad = 0;
const failures = [];
function check(label, condition, detail) {
  if (condition) return;
  bad += 1;
  failures.push(`${label}${detail ? `：${detail}` : ""}`);
}

// 1. 厂商表：id 唯一、每家都有名字、只有 custom 允许空 baseURL
const providers = ZH.llmProviders();
const ids = providers.map((p) => p.id);
check("厂商 id 不重复", new Set(ids).size === ids.length, ids.join(","));
check("每家都有名字", providers.every((p) => p.name));
check("只有自定义允许空 baseURL", providers.every((p) => p.id === "custom" || p.baseURL));
check("未知 id 回落到自定义", ZH.llmProvider("nope").id === "custom", ZH.llmProvider("nope").id);

// 2. URL 拼接：尾部斜杠、多余空白、带 /v1 的路径
check("去尾斜杠", ZH.llmChatUrl("https://x.test/v1/") === "https://x.test/v1/chat/completions", ZH.llmChatUrl("https://x.test/v1/"));
check("去空格", ZH.llmModelsUrl("  https://x.test/v1 ") === "https://x.test/v1/models", ZH.llmModelsUrl("  https://x.test/v1 "));
check("裸域名也能拼", ZH.llmModelsUrl("https://x.test") === "https://x.test/models", ZH.llmModelsUrl("https://x.test"));

// 3. 认证头：没 key 就不带 Authorization（别发个空 Bearer）
check("有 key 带 Bearer", ZH.llmAuthHeaders("sk-1").Authorization === "Bearer sk-1");
check("没 key 不带头", !("Authorization" in ZH.llmAuthHeaders("")));

// 4. 模型清单：data[]、models[]、字符串项、缺 id 的跳过
check("认 data 数组", ZH.llmParseModels({ data: [{ id: "a" }, { id: "b" }] }).join(",") === "a,b");
check("认 models 数组", ZH.llmParseModels({ models: [{ id: "m1" }] }).join(",") === "m1");
check("认字符串项", ZH.llmParseModels({ data: ["s1"] }).join(",") === "s1");
check("跳过没 id 的", ZH.llmParseModels({ data: [{ name: "n" }, { id: "ok" }] }).join(",") === "ok");
check("非清单返回空", ZH.llmParseModels({ foo: 1 }).length === 0);
check("null 不炸", ZH.llmParseModels(null).length === 0);

// 5. 分类器提示词：句子要编号、槽位名要齐、条数要写清
const clauses = ["脸型为标准鹅蛋脸", "白色长袖衬衫", "站在窗边"];
const prompt = ZH.llmClassifierPrompt(clauses);
check("提示词含全部槽位", ZH.DISMANTLE_SLOT_ORDER.every((slot) => prompt.includes(slot)));
check("提示词写明条数", prompt.includes("正好 3"), prompt.slice(0, 80));
check("句子按编号列出", prompt.includes("1. 脸型为标准鹅蛋脸") && prompt.includes("3. 站在窗边"));

// 6. 标签校验：正常、裸数组、代码块包裹、寒暄包裹、长度不符、名字不认识、null
check("标准 JSON", JSON.stringify(ZH.llmParseLabels('{"labels":["人物细节","服装","姿态"]}', 3).labels) === '["人物细节","服装","姿态"]');
check("裸数组", ZH.llmParseLabels('["人物细节","服装","姿态"]', 3).labels.length === 3);
check("代码块包裹", ZH.llmParseLabels('```json\n{"labels":["人物细节",null,"姿态"]}\n```', 3).labels[1] === null);
check("寒暄包裹", ZH.llmParseLabels('好的，结果如下：{"labels":["人物细节","服装","姿态"]}', 3).labels.length === 3);
check("长度不符报错", Boolean(ZH.llmParseLabels('{"labels":["人物细节"]}', 3).error));
check("不是 JSON 报错", Boolean(ZH.llmParseLabels("我拆不出来", 3).error));
check("空内容报错", Boolean(ZH.llmParseLabels("", 3).error));
check("不认识的槽位当 null", ZH.llmParseLabels('{"labels":["服装穿搭","服装","姿态"]}', 3).labels[0] === null);
check("返回空标签数组合法", ZH.llmParseLabels('{"labels":[]}', 0).labels.length === 0);

// 7. 合并：句子文本必须原样保留、null 进未归类、重复句只留一条
const merged = ZH.llmMerge(clauses, ["人物细节", "服装", null]);
check("句子原样进格", merged.slots["人物细节"] === clauses[0], merged.slots["人物细节"]);
check("未归类留下原句", merged.unmatched[0] === clauses[2], merged.unmatched[0]);
check("空格子不出现", !("姿态" in merged.slots));
const dup = ZH.llmMerge(["同一句", "同一句"], ["服装", "服装"]);
check("重复句只留一条", dup.slots["服装"] === "同一句", dup.slots["服装"]);

// 8. 句子守恒：所有句子要么进格要么进未归类
const total = Object.values(merged.slots).join("，").split("，").length + merged.unmatched.length;
check("句子守恒", total === clauses.length, `${total} vs ${clauses.length}`);

// 9. 反推图词后端（ComfyUI）：地址、API 格式工作流、两个节点 id
const apiGraph = {
  "3": { class_type: "LoadImage", inputs: { image: "a.png" } },
  "9": { class_type: "SaveText", inputs: { text: ["1", 0] } },
};
const okCfg = ZH.comfyReverseCheck({
  url: " http://127.0.0.1:8188/ ",
  workflow: JSON.stringify(apiGraph),
  imageNode: "3",
  textNode: "9",
});
check("反推配置通过", !okCfg.error, okCfg.error);
check("反推地址去尾斜杠", okCfg.url === "http://127.0.0.1:8188", okCfg.url);
check("连通地址拼得上", ZH.comfyStatsUrl("http://127.0.0.1:8188/") === "http://127.0.0.1:8188/system_stats");
// 地址留空 = 同源：页面由 ComfyUI 自己服务时走相对路径，浏览器不认为跨域
const sameOrigin = ZH.comfyReverseCheck({ url: "", workflow: JSON.stringify(apiGraph), imageNode: "3", textNode: "9" });
check("空地址=同源可用", !sameOrigin.error, sameOrigin.error);
check("同源地址拼成相对路径", ZH.comfyStatsUrl("") === "/system_stats", ZH.comfyStatsUrl(""));
check("同源上传地址", ZH.comfyUploadUrl("") === "/upload/image", ZH.comfyUploadUrl(""));
check("空工作流报错", Boolean(ZH.comfyReverseCheck({ url: "http://x", workflow: "  ", imageNode: "1", textNode: "2" }).error));
check("坏 JSON 报错", Boolean(ZH.comfyReverseCheck({ url: "http://x", workflow: "{oops", imageNode: "1", textNode: "2" }).error));
check("UI 格式被认出来", ZH.comfyReverseCheck({ url: "http://x", workflow: JSON.stringify({ nodes: [] }), imageNode: "1", textNode: "2" }).error.includes("API 格式"));
check("缺节点 id 报错", Boolean(ZH.comfyReverseCheck({ url: "http://x", workflow: JSON.stringify(apiGraph), imageNode: "", textNode: "9" }).error));
check("节点 id 对不上报错", ZH.comfyReverseCheck({ url: "http://x", workflow: JSON.stringify(apiGraph), imageNode: "3", textNode: "10" }).error.includes("10"));

// 10. ComfyUI 分支：地址拼接、图片节点字段、输出取文本
check("上传地址拼得上", ZH.comfyUploadUrl("http://127.0.0.1:8188/") === "http://127.0.0.1:8188/upload/image");
check("提交地址拼得上", ZH.comfyPromptUrl("http://x/") === "http://x/prompt");
check("history 地址拼得上", ZH.comfyHistoryUrl("http://x/", "p1") === "http://x/history/p1");
check("标准 LoadImage 认 image 字段", ZH.comfyImageField({ inputs: { image: "a.png", upload: "image" } }) === "image");
check("别的节点退到第一个字符串", ZH.comfyImageField({ inputs: { upload: "image", strength: 1 } }) === "upload");
check("没有字符串输入就空", ZH.comfyImageField({ inputs: { strength: 1 } }) === "");
check("没 inputs 不炸", ZH.comfyImageField({}) === "");
check("取 text 数组", ZH.comfyOutputText({ "9": { text: ["{\"画面基础\":\"x\"}"] } }, "9") === "{\"画面基础\":\"x\"}");
check("跳过空字符串", ZH.comfyOutputText({ "9": { text: ["", "有内容"] } }, "9") === "有内容");
check("嵌套对象也能掏", ZH.comfyOutputText({ "9": { result: [{ value: "深一层" }] } }, "9") === "深一层");
check("节点没输出就空", ZH.comfyOutputText({ "9": {} }, "9") === "");
check("节点不存在就空", ZH.comfyOutputText({}, "9") === "");
check("null 输出不炸", ZH.comfyOutputText(null, "9") === "");

// 11. 内置反推工作流：文件本身要能通过配置校验，图片/文本节点都得在里面
const preset = JSON.parse(fs.readFileSync(path.join(root, "data", "reverse_preset.json"), "utf8"));
const presetCfg = ZH.comfyReverseCheck({
  url: "http://127.0.0.1:8188",
  workflow: JSON.stringify(preset.workflow),
  imageNode: preset.imageNode,
  textNode: preset.textNode,
});
check("内置工作流通过校验", !presetCfg.error, presetCfg.error);
check("内置工作流有名字", typeof preset.name === "string" && preset.name.length > 0);
check("图片节点是 LoadImage", presetCfg.graph && presetCfg.graph[preset.imageNode].class_type === "LoadImage", presetCfg.graph && presetCfg.graph[preset.imageNode] && presetCfg.graph[preset.imageNode].class_type);
check("图片节点能填文件名", ZH.comfyImageField(presetCfg.graph[preset.imageNode]) === "image");
check("提示词要求输出 10 键 JSON", presetCfg.graph["75"].inputs["✏️ 自定义提示词"].includes("JSON"));

// 12. 版本钉住：指纹无视格式化、认得出改动，内置版带 version
const g1 = { "3": { class_type: "LoadImage", inputs: { image: "a.png", keep: true } } };
const g2 = { "3": { inputs: { keep: true, image: "a.png" }, class_type: "LoadImage" } };
const g3 = { "3": { class_type: "LoadImage", inputs: { image: "b.png", keep: true } } };
check("指纹无视键顺序", ZH.comfyHash(g1) === ZH.comfyHash(g2), `${ZH.comfyHash(g1)} vs ${ZH.comfyHash(g2)}`);
check("指纹是 8 位十六进制", /^[0-9a-f]{8}$/.test(ZH.comfyHash(g1)), ZH.comfyHash(g1));
check("改了值指纹就变", ZH.comfyHash(g1) !== ZH.comfyHash(g3));
check("字符串也能算指纹", ZH.comfyHash("abc") === ZH.comfyHash("abc") && ZH.comfyHash("abc") !== ZH.comfyHash("abd"));
check("同版认出内置", ZH.comfyIsBuiltin(g1, JSON.parse(JSON.stringify(g1))) === true);
check("改过就不算内置", ZH.comfyIsBuiltin(g3, g1) === false);
check("缺一边不算内置", ZH.comfyIsBuiltin(g1, null) === false && ZH.comfyIsBuiltin(null, g1) === false);
check("内置版带版本号", typeof preset.version === "string" && preset.version.length > 0, String(preset.version));

for (const failure of failures) console.log(`✗ ${failure}`);
console.log(`模型接入自检：${providers.length} 家厂商 · ${failures.length ? "有失败" : "全部通过 ✓"}`);
process.exit(bad === 0 ? 0 : 1);
