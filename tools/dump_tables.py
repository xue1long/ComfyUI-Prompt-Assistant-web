"""把插件 nodes.py 的内部数据表导出成 JSON，供网页版 JS 直接使用。

默认读我们自己的词库 zh-prompt-web/library/；--source plugin 改读插件目录的
phrase_library（只读，用来对照）。产物：data/plugin_tables.json
"""
import argparse
import json
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = Path(r"F:\ComfyUI-aki-v2\ComfyUI\custom_nodes\ComfyUI-Z-Image-Prompt-Builder")
LIBRARY = ROOT / "library"
OUT = ROOT / "data" / "plugin_tables.json"

SOURCES = {"library": LIBRARY, "plugin": PLUGIN / "phrase_library"}

LIB_ROOT_MARKER = 'LIBRARY_ROOT = Path(__file__).resolve().parent / "phrase_library"'


def load_nodes(library_dir: Path):
    """加载插件 nodes.py，把它的词库目录换成给定的目录。插件本身只读。

    shortcut: 直接改源码里那一行 LIBRARY_ROOT；上游动了那一行，这里要跟着改。
    """
    path = PLUGIN / "nodes.py"
    source = path.read_text(encoding="utf-8")
    if LIB_ROOT_MARKER not in source:
        raise SystemExit("nodes.py 里找不到 LIBRARY_ROOT 定义，无法切换词库目录")
    source = source.replace(LIB_ROOT_MARKER, f'LIBRARY_ROOT = Path(r"{library_dir}")')
    module = types.ModuleType("vivid_nodes")
    module.__file__ = str(path)
    sys.modules["vivid_nodes"] = module
    exec(compile(source, str(path), "exec"), module.__dict__)
    return module


def jsonable(value):
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    if isinstance(value, (set, frozenset)):
        return sorted(jsonable(v) for v in value)
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    raise TypeError(type(value))


def verified_table(library_dir: Path) -> dict:
    """库文件 -> 字段 id -> option id -> verified。没写 verified 的 option 不出现。"""
    table: dict = {}
    for path in sorted(library_dir.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for field_id, field in (data.get("fields") or {}).items():
            for option in field.get("options", []):
                verified = option.get("verified")
                if verified is None:
                    continue
                table.setdefault(path.name, {}).setdefault(field_id, {})[option["id"]] = verified
    return table


def main():
    parser = argparse.ArgumentParser(description="导出插件数据表")
    parser.add_argument("--source", choices=sorted(SOURCES), default="library", help="词库来源")
    parser.add_argument("--out", type=Path, default=OUT, help="产物路径")
    args = parser.parse_args()

    library_dir = SOURCES[args.source]
    nodes = load_nodes(library_dir)

    out = {}

    # 1) 所有模块级可序列化常量（整份词库的映射不要，词库另带）
    globals_out = {}
    for name, value in vars(nodes).items():
        if name.startswith("_") and name not in (
            "_PERSON_STANDARD_PREFIXES", "_CAMERA_SHOT_STANDARD", "_CAMERA_ANGLE_STANDARD",
            # 解析 resolve_fields 时要用到的私有规则表
            "_CLOTHING_RECIPE_FIELD_MAP", "_THEME_CATEGORY_DEFAULT_SCENE_CATEGORY",
            "_NEUTRAL_GENERIC_PHOTOGRAPHY_PROFILE_IDS", "_LEGACY_LIGHTING_PLAN_IDS",
        ):
            continue
        if callable(value) or isinstance(value, type(sys)):
            continue
        try:
            dumped = jsonable(value)
            text = json.dumps(dumped, ensure_ascii=False)
        except TypeError:
            continue
        if '"schema_version"' in text:      # 里面塞了整份词库
            continue
        globals_out[name] = dumped
    out["globals"] = globals_out

    # 插件里 LOCATION_SPECIFIC_THEMES 是 frozenset，跨进程迭代顺序随 PYTHONHASHSEED 变，
    # 会让 ALL_LOCATION_THEME_SCENE_BUNDLES 的顺序不稳定。这里按主题名排序，保证 dump 可复现。
    globals_out["ALL_LOCATION_THEME_SCENE_BUNDLES"] = [
        bundle
        for theme in sorted(nodes.THEME_SCENE_BUNDLES_BY_THEME)
        for bundle in nodes.THEME_SCENE_BUNDLES_BY_THEME[theme]
    ]
    globals_out["THEME_SCENE_BUNDLES_BY_THEME"] = {
        theme: globals_out["THEME_SCENE_BUNDLES_BY_THEME"][theme]
        for theme in sorted(globals_out["THEME_SCENE_BUNDLES_BY_THEME"])
    }

    # 2) FIELD_TEXT：字段 -> {选项label: 渲染后的句子}
    out["fieldText"] = {field: dict(texts) for field, texts in nodes.FIELD_TEXT.items()}

    # 3) 每个预设归一化后的完整字段表
    out["presetValues"] = {
        preset: jsonable(nodes._preset_values(preset)) for preset in nodes.PRESET_OPTIONS
    }

    # 4) 字段顺序
    out["fieldOrder"] = list(nodes.FIELD_ORDER)

    # 5) 验证记录：哪些措辞出图验证过
    out["verified"] = verified_table(library_dir)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.out.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(args.out)   # 原子替换，避免并行读取方读到半个文件
    print("wrote", args.out, args.out.stat().st_size, "bytes")
    print("source:", args.source, library_dir)
    print("globals:", len(globals_out), "fieldText fields:", len(out["fieldText"]),
          "verified:", len(out["verified"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
