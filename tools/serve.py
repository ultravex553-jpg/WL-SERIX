#!/usr/bin/env python3
"""Dev static server for the launcher. Sends no-store headers so edited modules
show up on the next reload (plain `python -m http.server` lets browsers cache
ES modules, which is a confusing way to lose an hour).

    python3 tools/serve.py [port]     # default 12000
"""

import http.server
import os
import socketserver
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 12000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("0.0.0.0", PORT), Handler) as httpd:
    print(f"ULTRAVEX dev server → http://localhost:{PORT}/")
    httpd.serve_forever()
