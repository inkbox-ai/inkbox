"""Run a local webhook handler alongside one unmodified SDK reconnect loop."""

import os
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path == "/webhook"
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"received " + body)


def check_network():
    for _ in range(50):
        try:
            with socket.create_connection(("proxy", 3128), timeout=1):
                break
        except ConnectionRefusedError:
            time.sleep(0.1)
    else:
        raise RuntimeError("Proxy unavailable")

    try:
        socket.create_connection(("edge.invalid", 443), timeout=1).close()
    except ConnectionRefusedError:
        print("Direct access blocked", flush=True)
    else:
        raise RuntimeError("Edge is reachable without the proxy")


def run_python():
    from inkbox import Inkbox

    inkbox = Inkbox(api_key="test-key", base_url="https://edge.invalid")
    listener = inkbox.tunnels.connect(
        name="agent",
        forward_to="http://127.0.0.1:8080",
        pool_size=1,
    )
    # Keep the process alive while the edge verifies both requests. Calling
    # listener.wait() here would mask a regression in automatic startup.
    try:
        threading.Event().wait(35)
    finally:
        listener.close()


# Ignore lowercase defaults injected by the local Docker CLI.
for key in ("http_proxy", "https_proxy", "no_proxy", "all_proxy"):
    os.environ.pop(key, None)
check_network()
server = HTTPServer(("127.0.0.1", 8080), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
if sys.argv[1] == "python":
    run_python()
elif sys.argv[1] == "typescript":
    subprocess.run(["node", "client.mjs"], check=True)
elif sys.argv[1] == "rust":
    subprocess.run(
        ["./rust-test", "--ignored", "proxy_only_sandbox", "--nocapture"], check=True
    )
else:
    raise ValueError(sys.argv[1])
