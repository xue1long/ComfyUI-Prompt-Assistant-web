"""把源码拼成单文件 dist/index.html（双击即用，不需要起服务器）。

用法：python tools/build.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def main():
    html = read(SRC / "index.html")
    tables = json.loads((ROOT / "data" / "plugin_tables.json").read_text(encoding="utf-8"))
    # JSON 放进 <script> 里要防 "</script>" 提前闭合
    data = json.dumps(tables, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    # 内置反推工作流（由 tools/workflow_to_api.js 从 ComfyUI 的 UI 工作流转出来）
    preset_path = ROOT / "data" / "reverse_preset.json"
    preset = json.dumps(
        json.loads(preset_path.read_text(encoding="utf-8")),
        ensure_ascii=False,
        separators=(",", ":"),
    ).replace("</", "<\\/")

    parts = {
        "{{CSS}}": read(SRC / "app.css"),
        "{{DATA}}": data,
        "{{REVERSE}}": preset,
        "{{RNG}}": read(SRC / "rng.js"),
        "{{COMPOSE}}": read(SRC / "compose.js"),
        "{{RESOLVE}}": read(SRC / "resolve.js"),
        "{{SLOTS}}": read(SRC / "slots.js"),
        "{{DISMANTLE}}": read(SRC / "dismantle.js"),
        "{{LLM}}": read(SRC / "llm.js"),
        "{{VISION}}": read(SRC / "vision.js"),
        "{{LIBRARY}}": read(SRC / "library.js"),
        "{{UI}}": read(SRC / "ui.js"),
    }
    for placeholder, content in parts.items():
        if placeholder not in html:
            raise SystemExit(f"模板里没有占位符 {placeholder}")
        html = html.replace(placeholder, content)

    DIST.mkdir(parents=True, exist_ok=True)
    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
