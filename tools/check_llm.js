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

for (const failure of failures) console.log(`✗ ${failure}`);
console.log(`模型接入自检：${providers.length} 家厂商 · ${failures.length ? "有失败" : "全部通过 ✓"}`);
process.exit(bad === 0 ? 0 : 1);
