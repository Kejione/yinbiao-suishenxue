"""Run the learning site on the computer and the local Wi-Fi network."""
import argparse
import ipaddress
import re
import socket
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent
STATIC = {'/', '/index.html', '/style.css', '/data.js', '/audio-data.js', '/app.js'}


class SiteHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def permitted(self):
        path = unquote(urlsplit(self.path).path)
        return path in STATIC or bool(re.fullmatch(r'/audio/[a-zA-Z0-9-]+\.mp3', path))

    def do_GET(self):
        if self.permitted():
            super().do_GET()
        else:
            self.send_error(404)

    def do_HEAD(self):
        if self.permitted():
            super().do_HEAD()
        else:
            self.send_error(404)

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        path = urlsplit(self.path).path
        cache = 'public, max-age=86400' if path.startswith('/audio/') else 'no-cache'
        self.send_header('Cache-Control', cache)
        super().end_headers()


def addresses():
    result = set()
    try:
        for value in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = ipaddress.ip_address(value[4][0])
            if any(address in ipaddress.ip_network(network) for network in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
                result.add(str(address))
    except OSError:
        pass
    return sorted(result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='音标随身学本地网页')
    parser.add_argument('--port', type=int, default=8766)
    parser.add_argument('--host', default='0.0.0.0')
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), SiteHandler)
    print(f'电脑打开 http://127.0.0.1:{args.port}/', flush=True)
    if args.host == '0.0.0.0':
        for address in addresses():
            print(f'同一网络的手机可尝试 http://{address}:{args.port}/', flush=True)
    print('保持此窗口运行，按 Ctrl+C 停止。', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
