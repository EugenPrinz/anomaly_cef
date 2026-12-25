"""The built site at its real address: python docs/webui/site/serve.py  ->  http://localhost:8130/anomaly_cef/"""
import http.server
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C  # noqa: E402

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "_build", "webui_site"))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webp": "image/webp", ".svg": "image/svg+xml"}

    def __init__(self, *a):
        super().__init__(*a, directory=OUT)

    def translate_path(self, path):
        if not path.startswith(C.BASE):
            return os.path.join(OUT, "no-such-file")
        return super().translate_path("/" + path[len(C.BASE):])

    def send_error(self, code, message=None, explain=None):
        page = os.path.join(OUT, "404.html")
        if code != 404 or not os.path.isfile(page):
            return super().send_error(code, message, explain)
        body = open(page, "rb").read()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8130
    print(f"http://localhost:{port}{C.BASE}", flush=True)
    Server(("127.0.0.1", port), Handler).serve_forever()
