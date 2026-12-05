"""冻结同步基线：记下插件源文件与词库的指纹，之后上游一变就能立刻发现。

用法：python tools/freeze_sync.py          # 校验（不改任何东西）
      python tools/freeze_sync.py --write  # 更新基线
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = Path(r"F:\ComfyUI-aki-v2\ComfyUI\custom_nodes\ComfyUI-Z-Image-Prompt-Builder")
BASELINE = ROOT / "tools" / "plugin_sync.json"


def fingerprint():
    """插件源文件与词库的指纹。跳过 12 位十六进制的重复副本（内容相同，只是冗余）。"""
    files = {}
    for path in sorted(PLUGIN.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(PLUGIN).as_posix()
        if re.search(r"-[0-9a-f]{12}\.", path.name):
            continue
        files[rel] = hashlib.sha256(path.read_bytes()).hexdigest()
    return files


def main():
    current = fingerprint()
    if "--write" in sys.argv:
        BASELINE.write_text(json.dumps(current, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"基线已更新：{len(current)} 个文件 → {BASELINE}")
        return 0
    if not BASELINE.exists():
        print("还没有基线，先跑一次 --write")
        return 1
    baseline = json.loads(BASELINE.read_text(encoding="utf-8"))
    changed = []
    for name, digest in baseline.items():
        if name not in current:
            changed.append(f"删除 {name}")
        elif current[name] != digest:
            changed.append(f"改动 {name}")
    for name in current:
        if name not in baseline:
            changed.append(f"新增 {name}")
    if changed:
        print("上游漂移：")
        for line in changed:
            print("  " + line)
        return 1
    print(f"上游未变（{len(current)} 个文件指纹一致）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
