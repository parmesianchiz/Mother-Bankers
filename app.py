"""Banker's Algorithm Simulator - web server.

Run:   python app.py            then open  http://localhost:8000
Uses only the Python standard library, nothing to install.
"""

import json
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

import banker

STATIC = Path(__file__).parent.joinpath("static").resolve()
MAX_BODY = 1_000_000  # bytes

# Set explicitly: on some Windows machines the registry maps .js/.css to text/plain,
# which makes the browser ignore the stylesheet/script.
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "BankersSim/2.0"

    # ---- helpers -------------------------------------------------------
    def _send(self, code, body: bytes, ctype="application/json", head=False):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _json(self, code, payload):
        self._send(code, json.dumps(payload).encode("utf-8"), "application/json")

    # ---- GET / HEAD: static files + health ------------------------------
    def _serve(self, head=False):
        try:
            path = unquote(urlparse(self.path).path)
            if path == "/api/health":
                return self._send(200, b'{"ok": true}', "application/json", head)
            if path == "/":
                path = "/index.html"
            target = (STATIC / path.lstrip("/")).resolve()
            if STATIC not in target.parents or not target.is_file():
                return self._send(404, b"Not found", "text/plain; charset=utf-8", head)
            ctype = TYPES.get(target.suffix.lower(), "application/octet-stream")
            self._send(200, target.read_bytes(), ctype, head)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:  # never leave the browser hanging
            self._send(500, b"Server error", "text/plain; charset=utf-8", head)

    def do_GET(self):
        self._serve()

    def do_HEAD(self):
        self._serve(head=True)

    # ---- POST: API -----------------------------------------------------
    def do_POST(self):
        try:
            route = urlparse(self.path).path
            if route not in ("/api/check", "/api/request"):
                return self._json(404, {"error": "Unknown endpoint."})

            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise banker.InputError("Bad request.")
            if length < 0:
                raise banker.InputError("Bad request.")
            if length > MAX_BODY:
                raise banker.InputError("Request too large.")

            try:
                data = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                raise banker.InputError("Bad request.")
            if not isinstance(data, dict):
                raise banker.InputError("Bad request.")

            state = banker.build_state(data.get("total"), data.get("allocation"), data.get("max"))

            if route == "/api/check":
                result = banker.safety_check(state["available"], state["allocation"], state["need"])
                return self._json(200, {"state": state, "check": result})

            result = banker.resource_request(state, data.get("process"), data.get("request"))
            return self._json(200, {"state": state, "result": result})

        except (banker.InputError, ValueError) as exc:      # includes JSONDecodeError
            return self._json(400, {"error": str(exc) or "Bad request."})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            return self._json(500, {"error": "Something went wrong on the server."})

    def log_message(self, fmt, *args):  # quieter console
        sys.stderr.write("  %s\n" % (fmt % args))


def main(port=8000):
    httpd = None
    for p in range(port, port + 20):               # if the port is busy, try the next one
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
            port = p
            break
        except OSError:
            continue
    if httpd is None:
        sys.exit("Could not find a free port. Try:  python app.py 5000")

    url = f"http://localhost:{port}"
    print(f"Banker's Algorithm Simulator running at {url}  (Ctrl+C to stop)")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    try:
        main(int(sys.argv[1]) if len(sys.argv) > 1 else 8000)
    except ValueError:
        sys.exit("Usage: python app.py [port]")
