"""给浏览器用的 CORS 中继：8124 → ComfyUI 8188。

为什么会需要它：ComfyUI 默认不发 Access-Control-Allow-Origin，页面（file:// 或
127.0.0.1:8123）直连会被浏览器拒。正经做法是启动 ComfyUI 时加
--enable-cors-header "*"；不想重启 ComfyUI 时就先拿这个顶上。

用法：python tools/comfy_cors_proxy.py [--port 8124] [--target http://127.0.0.1:8188]
shortcut: 只做一层转发，不缓存、不鉴权；ComfyUI 开了 CORS 就该删掉它。
"""
import argparse
import http.server
import urllib.error
import urllib.request

SKIP = {"host", "origin", "referer", "content-length", "connection"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8124)
    parser.add_argument("--target", default="http://127.0.0.1:8188")
    args = parser.parse_args()
    target = args.target.rstrip("/")

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def _relay(self, method):
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else None
            headers = {k: v for k, v in self.headers.items() if k.lower() not in SKIP}
            request = urllib.request.Request(f"{target}{self.path}", data=body, headers=headers, method=method)
            try:
                with urllib.request.urlopen(request, timeout=600) as response:
                    status, payload = response.status, response.read()
                    ctype = response.headers.get("Content-Type", "application/octet-stream")
            except urllib.error.HTTPError as error:
                status, payload = error.code, error.read()
                ctype = error.headers.get("Content-Type", "application/octet-stream")
            except urllib.error.URLError as error:
                status, payload, ctype = 502, str(error).encode("utf-8"), "text/plain; charset=utf-8"
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            self._relay("GET")

        def do_POST(self):
            self._relay("POST")

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"proxying 127.0.0.1:{args.port} -> {target} (CORS: *)", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
