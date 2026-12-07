"""反推提示词评测跑批：把固定图集逐张送进本机 ComfyUI，原始输出落盘。

用法：
    python tools/reverse_eval.py --version v5 --preset data/reverse_preset.json
    python tools/reverse_eval.py --version v6 --preset %TEMP%\\v6.json --temp 0.2

--preset 是跟 data/reverse_preset.json 同形状的文件（含 workflow / imageNode / textNode），
这样没入选的候选版本不用先写进仓库。图片清单见 eval/reverse-manifest.json。
原始输出写 eval/reverse-runs/<version>.json，不含图片；评分靠人对着原图判。
"""
import argparse
import json
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE = "http://127.0.0.1:8188"


def post_file(url: str, field: str, path: Path):
    boundary = f"----zh{uuid.uuid4().hex}"
    head = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{field}"; filename="{path.name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n"
    ).encode("utf-8")
    tail = f"\r\n--{boundary}--\r\n".encode("utf-8")
    body = head + path.read_bytes() + tail
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.loads(response.read())


def post_json(url: str, payload: dict):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"{}")


def wait_run(base: str, prompt_id: str, budget: float):
    started = time.time()
    while time.time() - started < budget:
        with urllib.request.urlopen(f"{base}/history/{prompt_id}", timeout=30) as response:
            history = json.loads(response.read())
        run = history.get(prompt_id)
        if run:
            return run, time.time() - started
        time.sleep(2)
    return None, time.time() - started


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", required=True, help="版本标签，如 v5")
    parser.add_argument("--preset", required=True, help="预设 JSON（workflow/imageNode/textNode）")
    parser.add_argument("--manifest", default=str(ROOT / "eval" / "reverse-manifest.json"))
    parser.add_argument("--base", default=DEFAULT_BASE)
    parser.add_argument("--seed", type=int, default=None, help="覆盖工作流里的随机种子")
    parser.add_argument("--temp", type=float, default=None, help="覆盖 🌡️ 采样温度")
    parser.add_argument("--budget", type=float, default=240)
    args = parser.parse_args()

    base = args.base.rstrip("/")
    preset = json.loads(Path(args.preset).read_text(encoding="utf-8"))
    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    seed = args.seed if args.seed is not None else manifest.get("seed", 12345)
    image_node = preset["imageNode"]
    text_node = preset["textNode"]

    rows = []
    for item in manifest["items"]:
        path = Path(item["path"])
        if not path.exists():
            print(f"[skip] missing: {path.name}")
            continue
        graph = json.loads(json.dumps(preset["workflow"]))
        node = graph[image_node]
        field = "image" if isinstance(node.get("inputs", {}).get("image"), str) else next(
            (k for k, v in (node.get("inputs") or {}).items() if isinstance(v, str)), ""
        )
        uploaded = post_file(f"{base}/upload/image", "image", path)
        node.setdefault("inputs", {})[field] = uploaded.get("name") or path.name

        for node_inputs in graph.values():
            inputs = node_inputs.get("inputs") or {}
            if "🎲 随机种子" in inputs:
                inputs["🎲 随机种子"] = seed
                inputs["🎯 种子控制"] = "固定"
            if args.temp is not None and "🌡️ 采样温度" in inputs:
                inputs["🌡️ 采样温度"] = args.temp

        status, queued = post_json(f"{base}/prompt", {"prompt": graph})
        if queued.get("error"):
            rows.append({**item, "error": queued.get("error"), "node_errors": queued.get("node_errors")})
            print(f"[FAIL] {item['category']} rejected: {queued.get('error')}")
            continue

        run, seconds = wait_run(base, queued["prompt_id"], args.budget)
        if not run:
            rows.append({**item, "error": "timeout", "sec": round(seconds, 1)})
            print(f"[FAIL] {item['category']} timeout")
            continue

        text = "".join(((run.get("outputs") or {}).get(text_node, {}) or {}).get("text") or [])
        try:
            slots = json.loads(text)
        except Exception:
            slots = None
        filled = sum(1 for v in (slots or {}).values() if isinstance(v, str) and v.strip())
        rows.append({
            "category": item["category"],
            "file": item["file"],
            "width": item["width"],
            "height": item["height"],
            "seed": seed,
            "id": queued["prompt_id"][:8],
            "sec": round(seconds, 1),
            "filled": filled,
            "slots": slots,
            "raw": text if slots is None else None,
        })
        print(f"[ok] {item['category']} {filled}/10 {seconds:.0f}s {queued['prompt_id'][:8]}", flush=True)

    out_dir = ROOT / "eval" / "reverse-runs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{args.version}.json"
    payload = {"version": args.version, "seed": seed, "temp": args.temp, "at": time.strftime("%Y-%m-%d %H:%M"), "runs": rows}
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total_filled = sum(r.get("filled", 0) for r in rows)
    print(f"\n{args.version}: {len(rows)} 张，共填写 {total_filled} 格，原始输出 -> {out}")


if __name__ == "__main__":
    main()
