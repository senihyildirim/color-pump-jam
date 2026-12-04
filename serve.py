"""Local preview server for Color Pump Jam.

Usage: python serve.py [port]   (default 8767), then open http://localhost:8767

The game is plain static files, but ES modules do not load from file://, so a
local server is needed. This one also disables caching so edits show on reload.
"""

import http.server
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8767
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), NoCacheHandler) as server:
        print(f"Color Pump Jam running at http://localhost:{port}")
        server.serve_forever()
