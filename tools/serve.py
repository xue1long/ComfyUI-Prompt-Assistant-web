"""本地静态服务：起 http、写 PID 文件、监听成功后自动开浏览器。

给 run.bat 用，也能直接跑：
    python tools/serve.py            # 起服务并打开页面
    python tools/serve.py --stop     # 停掉这个端口上本项目的实例

退出码（--stop 用）：
    0  没在跑，或已经停干净了
    1  端口被别的程序占着，没动它
    2  旧实例还活着，没杀掉
"""

import argparse
import json
import os
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = "127.0.0.1"


def pid_path(port: int) -> Path:
    return ROOT / f".server-{port}.pid"


def read_pidfile(port: int) -> dict:
    path = pid_path(port)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def clear_pidfile(port: int) -> None:
    try:
        pid_path(port).unlink()
    except OSError:
        pass


def clear_own_pidfile(port: int) -> None:
    """只删自己那一份。否则旧实例退出时会把刚接管的新实例的 PID 文件删掉。"""
    info = read_pidfile(port)
    if int(info.get("pid") or 0) == os.getpid():
        clear_pidfile(port)


def port_busy(port: int) -> bool:
    """能连上就说明有人在监听。"""
    with socket.socket() as sock:
        sock.settimeout(0.4)
        return sock.connect_ex((HOST, port)) == 0


def tasklist_image(pid: int) -> str:
    """这个 PID 还在不在；在的话返回镜像名，不在返回空串。

    不装 psutil：tasklist 是 Windows 自带的，几十毫秒。
    """
    try:
        done = subprocess.run(
            ["tasklist", "/FI", f"PID eq {pid}", "/NH", "/FO", "CSV"],
            capture_output=True, text=True, timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    for line in done.stdout.splitlines():
        cells = [cell.strip('"') for cell in line.split('","')]
        if len(cells) >= 2 and cells[1].strip('"') == str(pid):
            return cells[0].strip('"')
    return ""


def stop(port: int) -> int:
    """结束这个端口上属于本项目的实例。宁可少杀，不可错杀。"""
    info = read_pidfile(port)
    pid = int(info.get("pid") or 0)
    if pid:
        image = tasklist_image(pid)
        expected = Path(info.get("python") or "").name.lower()
        # 三条同时成立才动手：进程还在、镜像对得上、端口确实有人在听。
        if image and (not expected or image.lower() == expected) and port_busy(port):
            try:
                subprocess.run(["taskkill", "/F", "/PID", str(pid)],
                               capture_output=True, timeout=10)
            except (OSError, subprocess.SubprocessError):
                return 2
            for _ in range(50):
                if not port_busy(port):
                    clear_pidfile(port)
                    print(f"已停掉旧实例（pid {pid}，端口 {port}）")
                    return 0
                time.sleep(0.1)
            print(f"[!] 旧实例 pid {pid} 没杀掉，端口 {port} 还占着")
            return 2
        clear_pidfile(port)  # 进程没了或不是我们：只清理，不杀

    if port_busy(port):
        print(f"[x] 端口 {port} 上有别的程序在跑，没有动它。")
        print(f"    换个端口：set PORT=8802 后重开 run.bat")
        return 1
    return 0


def status(port: int, wait: float = 0.0) -> int:
    """这个端口上有没有本项目的活实例。给 run.bat 判断「是不是被新实例接管了」。

    要等一会儿：旧实例被杀掉之后，新实例可能还没监听完，立刻问必然答「没在跑」。
    """
    deadline = time.time() + max(0.0, wait)
    while True:
        info = read_pidfile(port)
        pid = int(info.get("pid") or 0)
        if pid and tasklist_image(pid) and port_busy(port):
            print(f"在跑：pid {pid}，端口 {port}")
            return 0
        if time.time() >= deadline:
            break
        time.sleep(0.2)
    print(f"没在跑：端口 {port}")
    return 1


def stale_build_hint() -> None:
    """dist 比 src 旧的话提醒一句，但不替用户重建。"""
    dist = ROOT / "dist" / "index.html"
    src = ROOT / "src"
    if not dist.exists():
        print("[!] 没有 dist/index.html，先跑 python tools/build.py")
        return
    newest = 0.0
    for path in src.glob("*"):
        if path.is_file():
            newest = max(newest, path.stat().st_mtime)
    if newest > dist.stat().st_mtime:
        print("[!] src 比 dist 新，页面可能是旧的。要更新就跑：python tools/build.py")


class Quiet(SimpleHTTPRequestHandler):
    """不刷屏：一次刷新页面就是几十行 200，会把启动提示冲掉。"""

    def log_message(self, fmt, *args):  # noqa: A003
        pass


def serve(port: int) -> int:
    try:
        httpd = ThreadingHTTPServer((HOST, port), lambda *a, **k: Quiet(*a, directory=str(ROOT), **k))
    except OSError as error:
        print(f"[x] 端口 {port} 起不来：{error}")
        return 1

    pid_path(port).write_text(json.dumps({
        "pid": os.getpid(),
        "port": port,
        "python": sys.executable,
        "started": time.strftime("%Y-%m-%dT%H:%M:%S"),
    }, ensure_ascii=False, indent=2), encoding="utf-8")

    url = f"http://{HOST}:{port}/dist/index.html"
    print(f"服务已就绪：{url}")
    print("关掉这个窗口就停服务；再双击 run.bat 会重启它。")
    stale_build_hint()
    threading.Timer(0.35, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        clear_own_pidfile(port)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT") or 8801))
    parser.add_argument("--stop", action="store_true", help="停掉本端口上属于本项目的实例")
    parser.add_argument("--status", action="store_true", help="这个端口上有没有本项目的活实例")
    parser.add_argument("--wait", type=float, default=0.0, help="配合 --status：最多等这么多秒")
    args = parser.parse_args()
    if args.stop:
        return stop(args.port)
    if args.status:
        return status(args.port, args.wait)
    return serve(args.port)


if __name__ == "__main__":
    sys.exit(main())
