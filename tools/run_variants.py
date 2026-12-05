"""提示词 → 出图 → 评分表。

读 variants/*.json，逐条发给本机 ComfyUI（POST /prompt）出图，轮询 /history/{prompt_id}
取结果，图片按 filename_prefix 落到 ComfyUI/output/zh_prompt_loop/，评分表写 eval/scores.csv。

用法：
    python tools/run_variants.py                # 只跑还没出过的变体（幂等）
    python tools/run_variants.py --force        # 全部重出
    python tools/run_variants.py --only cafe-03 # 只跑指定变体
"""
import argparse
import csv
import hashlib
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VARIANTS_DIR = ROOT / "variants"
EVAL_DIR = ROOT / "eval"
CSV_PATH = EVAL_DIR / "scores.csv"

COMFY = "http://127.0.0.1:8188"
COMFY_ROOT = Path(r"F:\ComfyUI-aki-v2\ComfyUI")
OUT_SUBDIR = "zh_prompt_loop"

CURRENT_CHAIN = ["two"]  # "two" 两段（底模 → Turbo）；"single" 单段 Turbo

# 主干工作流 A_ZImage_文生图-VividMuse-主干.json 的节点链参数
TURBO_MODEL = "Z-Image_Turbo_fp8.safetensors"
DISTILL_LORA = "Z-Image\\Z-Image-Fun-Lora-Distill-8-Steps-2603-ComfyUI.safetensors"
LORA_STRENGTH = 0.45
CLIP_NAME = "qwen_3_4b.safetensors"
CLIP_TYPE = "qwen_image"
VAE_NAME = "ae.safetensors"

COLUMNS = ["prompt_id", "variant_name", "preset", "prompt_seed", "params_seed",
           "prompt_sha", "image_file", "score", "note"]
EXAMPLE = ("# 示例行（人工评分后可删）：<prompt_id>,cafe-00,日系咖啡馆暖调近景人像,1000,1000,"
           "0123456789abcdef,zh_prompt_loop/cafe-00_00001_.png,4,构图稳、暖调到位")


def request(url, payload=None, timeout=120):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {err.code} {url}\n{body}") from err


def sampler(variant, model, latent_in, start, end, add_noise, leftover):
    p = variant["params"]
    return {"class_type": "KSamplerAdvanced", "inputs": {
        "model": model,
        "add_noise": add_noise,
        "noise_seed": int(p["seed"]),
        "steps": int(p["steps"]),
        "cfg": float(p["cfg"]),
        "sampler_name": p["sampler"],
        "scheduler": p["scheduler"],
        "positive": ["5", 0],
        "negative": ["6", 0],
        "latent_image": latent_in,
        "start_at_step": start,
        "end_at_step": end,
        "return_with_leftover_noise": leftover,
    }}


def graph(variant, prefix, two_stage):
    """照主干工作流搭节点链：两段（底模 → Turbo）或单段（Turbo）。"""
    p = variant["params"]
    g = {
        "4": {"class_type": "CLIPLoader",
              "inputs": {"clip_name": CLIP_NAME, "type": CLIP_TYPE, "device": "default"}},
        "5": {"class_type": "CLIPTextEncode",
              "inputs": {"text": variant["prompt"], "clip": ["4", 0]}},
        "6": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}},
        "7": {"class_type": "EmptyLatentImage",
              "inputs": {"width": int(p["width"]), "height": int(p["height"]), "batch_size": 1}},
    }
    if two_stage:
        g["1"] = {"class_type": "UNETLoader",
                  "inputs": {"unet_name": p["model"], "weight_dtype": "default"}}
        g["2"] = {"class_type": "LoraLoaderModelOnly",
                  "inputs": {"model": ["1", 0], "lora_name": DISTILL_LORA,
                             "strength_model": LORA_STRENGTH}}
        g["3"] = {"class_type": "UNETLoader",
                  "inputs": {"unet_name": TURBO_MODEL, "weight_dtype": "default"}}
        g["8"] = sampler(variant, ["2", 0], ["7", 0], 0, 4, "enable", "enable")
        g["9"] = sampler(variant, ["3", 0], ["8", 0], 4, 10000, "disable", "disable")
        g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": ["10", 0]}}
    else:
        g["3"] = {"class_type": "UNETLoader",
                  "inputs": {"unet_name": TURBO_MODEL, "weight_dtype": "default"}}
        g["8"] = sampler(variant, ["3", 0], ["7", 0], 0, 10000, "enable", "disable")
        g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["10", 0]}}
    g["10"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_NAME}}
    g["12"] = {"class_type": "SaveImage", "inputs": {"images": ["11", 0], "filename_prefix": prefix}}
    return g


def error_text(status):
    parts = []
    for message in status.get("messages", []):
        if isinstance(message, list) and len(message) > 1:
            parts.append(str(message[1]))
    return " | ".join(parts) or json.dumps(status, ensure_ascii=False)[:500]


def run_variant(variant, prefix, timeout_s):
    """提交 → 轮询 → 返回 (prompt_id, 相对 ComfyUI/output/ 的图片路径)。"""
    prompt_id = request(f"{COMFY}/prompt", {"prompt": graph(variant, prefix, CURRENT_CHAIN[0])})["prompt_id"]
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        time.sleep(3)
        history = request(f"{COMFY}/history/{prompt_id}")
        if prompt_id not in history:
            continue
        entry = history[prompt_id]
        status = entry.get("status", {})
        if status.get("status_str") == "error":
            raise RuntimeError(f"执行失败：{error_text(status)}")
        images = [img for out in entry.get("outputs", {}).values()
                  for img in out.get("images", []) if img.get("type") == "output"]
        if not images:
            raise RuntimeError(f"没有输出图片：{json.dumps(entry.get('outputs', {}), ensure_ascii=False)[:400]}")
        image = images[0]
        relative = Path(image.get("subfolder") or "") / image["filename"]
        # history 里有记录不等于文件已经落盘。评分表是证据，宁可报错也不能记一条指向
        # 不存在的图片的行（曾经出现过：CSV 有记录、output 里没有那张图）。
        on_disk = COMFY_ROOT / "output" / relative
        for _ in range(10):
            if on_disk.exists() and on_disk.stat().st_size > 0:
                return prompt_id, relative.as_posix()
            time.sleep(1)
        raise RuntimeError(f"history 返回了图片但文件不在磁盘上：{on_disk}")
    raise TimeoutError(f"超过 {timeout_s:.0f} 秒还没出图")


def read_rows():
    if not CSV_PATH.exists():
        return []
    rows = []
    with CSV_PATH.open(encoding="utf-8", newline="") as fh:
        for row in csv.reader(fh):
            if len(row) < len(COLUMNS) or row[0].startswith("#") or row[0] == COLUMNS[0]:
                continue
            rows.append(row)
    return rows


def write_rows(rows):
    """整表原子写：先写临时文件再替换，避免并发读到半个文件或互相截断。

    调用方必须传**全部**行（不是本次过滤出的子集），否则 --only 会把别的行冲掉。
    """
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    tmp = CSV_PATH.with_suffix(".csv.tmp")
    with tmp.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh, lineterminator="\n")
        writer.writerow(COLUMNS)
        fh.write(EXAMPLE + "\n")
        for row in rows:
            writer.writerow(row)
    tmp.replace(CSV_PATH)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="已经出过的变体也重出")
    ap.add_argument("--only", help="只跑这些变体名，逗号分隔")
    ap.add_argument("--timeout", type=float, default=300.0, help="单张超时秒数，超时换轻量模型")
    ap.add_argument("--limit", type=int, default=0, help="只跑前 N 个变体")
    args = ap.parse_args()

    variants = sorted(VARIANTS_DIR.glob("*.json"), key=lambda path: path.stem)
    if args.only:
        wanted = {name.strip() for name in args.only.split(",") if name.strip()}
        variants = [v for v in variants if v.stem in wanted]
    if args.limit:
        variants = variants[:args.limit]
    if not variants:
        sys.exit("没有变体可跑")

    info = request(f"{COMFY}/object_info")
    for cls in ("UNETLoader", "CLIPLoader", "CLIPTextEncode", "ConditioningZeroOut",
                "KSamplerAdvanced", "VAELoader", "VAEDecode", "SaveImage", "EmptyLatentImage"):
        if cls not in info:
            sys.exit(f"ComfyUI 缺少节点类 {cls}")

    CURRENT_CHAIN[0] = "two" if "LoraLoaderModelOnly" in info else "single"
    if CURRENT_CHAIN[0] == "single":
        print("没有 LoraLoaderModelOnly，直接走单段 Turbo 链")

    rows = {row[1]: row for row in read_rows()}

    def flush():
        write_rows([rows[name] for name in sorted(rows)])

    for path in variants:
        variant = json.loads(path.read_text(encoding="utf-8"))
        name = variant["name"]
        if name in rows and not args.force:
            print(f"{name}: 已有记录（prompt_id={rows[name][0]}），跳过")
            continue

        started = time.time()
        try:
            prompt_id, image_file = run_variant(variant, f"{OUT_SUBDIR}/{name}", args.timeout)
        except (TimeoutError, RuntimeError) as err:
            if CURRENT_CHAIN[0] == "two":
                print(f"{name}: {err} —— 退回单段 Turbo 链重试")
                CURRENT_CHAIN[0] = "single"
                started = time.time()
                try:
                    prompt_id, image_file = run_variant(variant, f"{OUT_SUBDIR}/{name}", args.timeout)
                except (TimeoutError, RuntimeError) as err2:
                    print(f"{name}: 单段也失败：{err2}")
                    continue
            else:
                print(f"{name}: 失败：{err}")
                continue

        elapsed = time.time() - started
        old = rows.get(name)
        row = [prompt_id, name, variant["preset"], variant["seed"], str(variant["params"]["seed"]),
               hashlib.sha256(variant["prompt"].encode("utf-8")).hexdigest()[:16], image_file,
               old[7] if old else "", old[8] if old else ""]
        rows[name] = row
        flush()
        print(f"{name}: {prompt_id} {image_file} 用时 {elapsed:.0f}s")

    flush()
    print(f"评分表：{CSV_PATH}（{len(rows)} 行）")


if __name__ == "__main__":
    main()
