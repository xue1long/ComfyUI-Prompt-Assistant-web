"""核对 library/ 的措辞与 vendor 快照逐字相同（忽略 schema 文件与 verified 字段）。

用法：python tools/verify_fork.py
期望：每个词库的措辞差异都是 0 条。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIBRARY = ROOT / "library"
VENDOR = ROOT / "vendor" / "plugin-2026-12-04" / "phrase_library"

# 7 个词库 + compatibility_v1（只比措辞部分），schema 文件不比
FILES = [
    "core_v1.json", "scene_v1.json", "pose_v1.json", "camera_visual_v1.json",
    "detail_props_v1.json", "advanced_extensions_v1.json", "theme_media_v1.json",
    "compatibility_v1.json",
]


def strip_verified(value):
    """去掉 verified 字段：它是分叉后自己加的，不算措辞差异。"""
    if isinstance(value, dict):
        return {k: strip_verified(v) for k, v in value.items() if k != "verified"}
    if isinstance(value, list):
        return [strip_verified(v) for v in value]
    return value


def diff(a, b, path=""):
    """逐字差异，路径用 JSON 风格。"""
    if type(a) is not type(b):
        return [(path, a, b)]
    if isinstance(a, dict):
        out = []
        for key in sorted(set(a) | set(b)):
            sub = f"{path}.{key}" if path else key
            if key not in a:
                out.append((sub, "<缺>", b[key]))
            elif key not in b:
                out.append((sub, a[key], "<缺>"))
            else:
                out += diff(a[key], b[key], sub)
        return out
    if isinstance(a, list):
        out = []
        if len(a) != len(b):
            out.append((path, f"{len(a)} 项", f"{len(b)} 项"))
        for index, (x, y) in enumerate(zip(a, b)):
            out += diff(x, y, f"{path}[{index}]")
        return out
    return [] if a == b else [(path, a, b)]


def option_count(data: dict) -> int:
    return sum(len(field.get("options", [])) for field in (data.get("fields") or {}).values())


def main():
    failed = 0
    total_options = 0
    for name in FILES:
        lib_path = LIBRARY / name
        vendor_path = VENDOR / name
        if not lib_path.exists() or not vendor_path.exists():
            print(f"{name}: 文件缺失")
            failed += 1
            continue
        lib = strip_verified(json.loads(lib_path.read_text(encoding="utf-8")))
        vendor = json.loads(vendor_path.read_text(encoding="utf-8"))
        diffs = diff(lib, vendor)
        options = option_count(lib)
        total_options += options
        scope = f"option {options} 条" if options else "无 fields，整份比对"
        print(f"{name}: {scope}，措辞差异 {len(diffs)} 条")
        for path, ours, theirs in diffs[:10]:
            print(f"    {path}: 我们={ours!r} 快照={theirs!r}")
        if diffs:
            failed += 1

    print(f"合计 option {total_options} 条，差异文件 {failed} 个")
    if failed:
        print("校验失败：library 与 vendor 快照的措辞不一致")
        return 1
    print("校验通过：措辞与 vendor 快照逐字相同")
    return 0


if __name__ == "__main__":
    sys.exit(main())
