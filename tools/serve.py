#!/usr/bin/env python3
"""Static file server for the Space Out of Control build, with cache headers that suit it.

The page (index.html), manifest and icons are sent with `Cache-Control: no-cache`, so
browsers check for a new version on every visit (a cheap 304 when unchanged). Without
this header, Safari may keep showing an old copy for hours. The content-hashed script
(main.js?v=<hash>) never changes, so it may be cached for good.

GET /diag?... returns 204 and is only logged (the game reports screen sizes there).

Usage: serve.py --directory DIR [--bind ADDR] [--port PORT]
"""
import argparse
import functools
import http.server
import re

HASHED = re.compile(r"\.js\?v=[0-9a-f]+$")


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        # The game reports the screen sizes it sees as /diag?... (layout debugging on real
        # phones). The query string lands in the request log; nothing else is stored.
        if self.path.startswith("/diag"):
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def end_headers(self):
        if HASHED.search(self.path):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--directory", required=True)
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    handler = functools.partial(Handler, directory=a.directory)
    with http.server.ThreadingHTTPServer((a.bind, a.port), handler) as httpd:
        httpd.serve_forever()


if __name__ == "__main__":
    main()
