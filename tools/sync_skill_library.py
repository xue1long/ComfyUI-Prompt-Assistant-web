"""把 zh-prompt-web/library/ 的词库同步到 zh-photo-prompt skill 目录。

用法：python tools/sync_skill_library.py --check   # 只比对并报告差异，不写
      python tools/sync_skill_library.py --write   # 写入
"""
import argparse
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "library"
TARGET = Path(r"C:\Users\hp\.dsh\skills\zh-photo-prompt\references\phrase_library")

# 12 位十六进制后缀的重复副本（冗余），比对与写入都跳过
HEX_COPY = re.compile(r"-[0-9a-f]{12}\.")


def is_hex_copy(path: Path) -> bool:
    return bool(HEX_COPY.search(path.name))


def main():
    parser = argparse.ArgumentParser(description="同步词库到 skill 目录")
    parser.add_argument("--check", action="store_true", help="只比对并报告（默认行为）")
    parser.add_argument("--write", action="store_true", help="真的写入")
    args = parser.parse_args()

    if not TARGET.is_dir():
        print(f"skill 目录不存在：{TARGET}")
        return 1

    sources = sorted(p for p in SOURCE.glob("*.json") if not is_hex_copy(p))
    pending = []
    for src in sources:
        dst = TARGET / src.name
        if not dst.exists():
            pending.append((src, "缺失"))
        elif dst.read_bytes() != src.read_bytes():
            pending.append((src, "内容不同"))

    extra = sorted(p for p in TARGET.glob("*.json") if not is_hex_copy(p) and p.name not in
                   {s.name for s in sources})

    if args.write:
        for src, _ in pending:
            shutil.copy2(src, TARGET / src.name)
        print(f"已写入 {len(pending)} 个文件 → {TARGET}")
        for src, why in pending:
            print(f"  {src.name}（{why}）")
        return 0

    print(f"待同步 {len(pending)} 个文件（源 {SOURCE} → 目标 {TARGET}）")
    for src, why in pending:
        print(f"  {src.name}（{why}）")
    for path in extra:
        print(f"  目标多出 {path.name}（不在源里）")
    if not pending and not extra:
        print("  一致，无需同步")
    return 0


if __name__ == "__main__":
    sys.exit(main())
