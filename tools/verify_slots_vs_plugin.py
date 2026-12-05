"""端到端对照：槽位重抽后的网页版输出 vs 本机 ComfyUI 真节点。

重抽把抽到的值落地成显式请求值，网页版和真节点吃的是同一批字段值，
输出必须逐字一致。用法：python tools/verify_slots_vs_plugin.py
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
    node = NODE if Path(NODE).exists() else "node"
    subprocess.run([node, str(ROOT / "tools" / "dump_slot_rolls.js")], check=True)
    cases = json.loads((ROOT / "tools" / "slot_rolls.json").read_text(encoding="utf-8"))

    info = get(f"{COMFY}/object_info")
    if NODE_CLASS not in info:
        sys.exit("ComfyUI 没跑，或插件节点没加载")
    field_names = [name for name in info[NODE_CLASS]["input"]["required"] if name not in
                   ("预设", "提示词密度", "随机范围", "随机种子")]

    bad = 0
    report = []
    for case in cases:
        inputs = {
            "预设": case["preset"],
            "提示词密度": case["density"],
            "随机范围": case["scope"],
            "随机种子": int(case["seed"]),
            "自由提示词": "",
        }
        for field in field_names:
            inputs[field] = case["requested"].get(field, FOLLOW)
        graph = {
            "1": {"class_type": NODE_CLASS, "inputs": inputs},
            "2": {"class_type": "SaveText",
                  "inputs": {"text": ["1", 0], "filename_prefix": "verify_slots", "format": "txt"}},
        }
        comfy_text = run_node(graph)
        if comfy_text is None:
            report.append(f"[超时] {case['name']}")
            continue
        if comfy_text != case["prompt"]:
            bad += 1
            report.append(f"[不一致] {case['name']}")
            report.append(f"  plugin: {comfy_text[:200]}")
            report.append(f"  web   : {case['prompt'][:200]}")
    report.append(f"槽位重抽对照 {len(cases)} 条，不一致 {bad} 条")
    text = "\n".join(report)
    (ROOT / "tools" / "verify_slots_report.txt").write_text(text, encoding="utf-8")
    print(text.encode("ascii", "replace").decode("ascii"))
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
