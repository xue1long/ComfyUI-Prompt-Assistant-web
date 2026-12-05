"""端到端对照：网页版 JS 的输出 vs 本机 ComfyUI 里真节点（VividMuse_ZImageChinesePromptBuilder）的输出。

用法：python tools/verify_vs_plugin.py [样本数]
"""
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NODE = r"C:\Users\hp\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
COMFY = "http://127.0.0.1:8188"
NODE_CLASS = "VividMuse_ZImageChinesePromptBuilder"
FOLLOW = "跟随预设"


def get(url):
    return json.load(urllib.request.urlopen(url, timeout=30))


def post(url, payload):
    request = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                     headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request, timeout=60))


def run_node(prompt_graph, timeout=120):
    result = post(f"{COMFY}/prompt", {"prompt": prompt_graph})
    prompt_id = result["prompt_id"]
    for _ in range(timeout // 2):
        time.sleep(2)
        history = get(f"{COMFY}/history/{prompt_id}")
        if prompt_id in history:
            outputs = history[prompt_id].get("outputs", {})
            return (outputs.get("2", {}).get("text") or [""])[0]
    return None


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    fixtures = json.loads((ROOT / "tools" / "fixtures.json").read_text(encoding="utf-8"))
    web = {item["name"]: item for item in
           json.loads((ROOT / "tools" / "web_prompts.json").read_text(encoding="utf-8"))}

    info = get(f"{COMFY}/object_info")
    if NODE_CLASS not in info:
        sys.exit("ComfyUI 没跑，或插件节点没加载")
    field_names = [name for name in info[NODE_CLASS]["input"]["required"] if name not in
                   ("预设", "提示词密度", "随机范围", "随机种子")]

    step = max(1, len(fixtures) // limit)
    samples = fixtures[::step][:limit]
    bad = 0
    report = []
    for fixture in samples:
        inputs = {
            "预设": fixture["preset"],
            "提示词密度": fixture["density"],
            "随机范围": fixture["scope"],
            "随机种子": int(fixture["seed"]),
            "自由提示词": fixture.get("free", ""),
            "拼接位置": fixture.get("join", "自由提示词在前"),
        }
        for field in field_names:
            inputs[field] = fixture["requested"].get(field, FOLLOW)
        graph = {
            "1": {"class_type": NODE_CLASS, "inputs": inputs},
            "2": {"class_type": "SaveText",
                  "inputs": {"text": ["1", 0], "filename_prefix": "verify", "format": "txt"}},
        }
        comfy_text = run_node(graph)
        web_item = web.get(fixture["name"])
        if comfy_text is None:
            report.append(f"[超时] {fixture['name']}")
            continue
        if comfy_text != web_item["prompt"]:
            bad += 1
            report.append(f"[不一致] {fixture['name']}")
            report.append(f"  plugin: {comfy_text[:200]}")
            report.append(f"  web   : {web_item['prompt'][:200]}")
    report.append(f"对照 {len(samples)} 条，不一致 {bad} 条")
    text = "\n".join(report)
    (ROOT / "tools" / "verify_report.txt").write_text(text, encoding="utf-8")
    print(text.encode("ascii", "replace").decode("ascii"))
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
