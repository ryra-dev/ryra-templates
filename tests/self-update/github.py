"""Stands in for github.com: ryra-dev/ryra-templates comes from a repository here, and the rest from GitHub."""
import http.server
import os
import re
import ssl
import subprocess
import sys

root, certificate, key, port = sys.argv[1:]
repository = os.path.join(root, "ryra-dev", "ryra-templates.git")
OURS = "/ryra-dev/ryra-templates"


class GitHub(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, form, *args):
        print(self.address_string(), form % args, flush=True)

    def answer(self, status, headers, body=b""):
        self.send_response(status)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if os.path.exists(os.path.join(root, "down")):
            return self.answer(503, [])
        if not path.startswith(OURS):
            asked = re.fullmatch(r"/([^/]+/[^/]+)/archive/([0-9a-f]{40})\.tar\.gz", path)
            if not asked:
                return self.answer(404, [])
            return self.answer(302, [("Location", "https://codeload.github.com/%s/tar.gz/%s" % asked.groups())])
        asked = re.fullmatch(re.escape(OURS) + r"/archive/([0-9a-f]{40})\.tar\.gz", path)
        if asked:
            made = subprocess.run(
                ["git", "-C", repository, "archive", "--format=tar.gz", "--prefix=ryra-templates/", asked[1]],
                capture_output=True,
            )
            if made.returncode:
                return self.answer(404, [])
            return self.answer(200, [("Content-Type", "application/x-gzip")], made.stdout)
        inside = path[len(OURS):].removeprefix(".git")
        sent = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        environment = dict(
            os.environ,
            GIT_PROJECT_ROOT=root,
            GIT_HTTP_EXPORT_ALL="1",
            PATH_INFO=OURS + ".git" + inside,
            QUERY_STRING=query,
            REQUEST_METHOD=self.command,
            CONTENT_TYPE=self.headers.get("Content-Type", ""),
            CONTENT_LENGTH=str(len(sent)),
            HTTP_CONTENT_ENCODING=self.headers.get("Content-Encoding", ""),
            GIT_PROTOCOL=self.headers.get("Git-Protocol", ""),
        )
        made = subprocess.run(["git", "http-backend"], input=sent, env=environment, capture_output=True)
        head, _, body = made.stdout.partition(b"\r\n\r\n")
        headers = [tuple(line.split(": ", 1)) for line in head.decode().split("\r\n") if line]
        status = next((int(value.split()[0]) for name, value in headers if name == "Status"), 200)
        self.answer(status, [header for header in headers if header[0] != "Status"], body)

    do_POST = do_HEAD = do_GET


server = http.server.ThreadingHTTPServer(("127.0.0.1", int(port)), GitHub)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(certificate, key)
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
