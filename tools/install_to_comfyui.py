"""把打包好的单文件页面放进 ComfyUI 的静态目录，从 ComfyUI 自己的端口打开。

为什么这么做：浏览器对跨域请求要 CORS 头，ComfyUI 默认不发。把页面搬进它的静态目录后，
页面和 /prompt、/upload/image、/history 同源，浏览器根本不走 CORS——比开 CORS 参数、
比架中继都干净。

用法：
    python tools/install_to_comfyui.py                 # 自动找 ComfyUI 的静态目录
    python tools/install_to_comfyui.py --static-dir F:\\...\\comfyui_frontend_package\\static
    python tools/install_to_comfyui.py --name zh-prompt.html

shortcut: 写进的是 site-packages 里的前端包目录，升级 ComfyUI 前端后可能被覆盖；
重跑一次这个脚本即可（它是幂等的）。
"""
import argparse
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist" / "index.html"


def find_comfy_root(start: Path):
    """从项目目录往上找 ComfyUI 根（有 main.py + web/ 或 python/ 的那层）。"""
    for candidate in [start, *start.parents]:
        if (candidate / "main.py").is_file() and ((candidate / "web").is_dir() or (candidate / "python").is_dir()):
            return candidate
        child = candidate / "ComfyUI"
        if (child / "main.py").is_file():
            return child
    return None


def static_candidates(comfy_root: Path):
    # 便携包常见两种布局：前端包在 <根>/python/Lib/site-packages，或在 <ComfyUI>/python/…
    # comfy_root 可能指到 <根>，也可能指到 <根>/ComfyUI，两边都试。
    roots = [comfy_root]
    if comfy_root.parent != comfy_root:
        roots.append(comfy_root.parent)
    for base in roots:
        yield base / "python" / "Lib" / "site-packages" / "comfyui_frontend_package" / "static"
        yield base / "web"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--static-dir", default=None, help="ComfyUI 的静态目录（默认自动找）")
    parser.add_argument("--name", default="zh-prompt.html", help="装进去的文件名")
    args = parser.parse_args()

    if not DIST.is_file():
        sys.exit(f"没有 {DIST}，先跑 python tools/build.py")

    static_dir = Path(args.static_dir) if args.static_dir else None
    if static_dir is None:
        comfy_root = find_comfy_root(ROOT)
        if comfy_root is None:
            sys.exit("找不到 ComfyUI 目录，用 --static-dir 指定它的静态目录（含 index.html 的那层）")
        for candidate in static_candidates(comfy_root):
            if (candidate / "index.html").is_file():
                static_dir = candidate
                break
    if static_dir is None or not static_dir.is_dir():
        sys.exit("静态目录不存在：用 --static-dir 指定含 index.html 的目录")

    target = static_dir / args.name
    shutil.copyfile(DIST, target)
    size = target.stat().st_size / 1024
    print(f"已装到 {target}（{size:.0f} KB）")
    print(f"用浏览器打开：http://127.0.0.1:8188/{args.name}")
    print("地址一栏留空 = 同源，不需要 CORS，也不需要中继。")


if __name__ == "__main__":
    main()
