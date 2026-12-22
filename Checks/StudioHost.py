"""Serve Saaj Web with the iOS analysis binary. Bind only to loopback.

Use behind an authenticated HTTPS reverse proxy to enable other devices.
Only canonical PCM is accepted. No file URLs, filenames or accounts.
"""
import argparse
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import selectors
import shutil
import signal
import socket
import struct
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
ROUTES = {'analyze', 'vocals', 'instrument', 'chords', 'bass', 'separate', 'ensemble'}
LIMIT = 44100 * 4 * 60 * 60
# A single heavy inference at a time. A second (e.g. a Parts request) waits.
SLOTS = threading.BoundedSemaphore(2)
CORE = threading.Lock()


def public_files():
    paths = [p for p in ROOT.iterdir() if p.suffix in ('.js', '.html', '.webmanifest', '.css')]
    for name in ('assets', 'vendor'):
        paths.extend((ROOT / name).rglob('*'))
    return {'/' + p.relative_to(ROOT).as_posix(): p for p in paths
            if p.is_file() and p.resolve() == p and not any(
                item.startswith('.') or item == 'node_modules' for item in p.relative_to(ROOT).parts)}


def validate(header, count):
    if len(header) != 44 or not 44 < count <= LIMIT + 44:
        return False
    riff, size, wave, fmt, n, encoding, channels, rate, byte_rate, align, bits, tag, data = struct.unpack(
        '<4sI4s4sIHHIIHH4sI', header)
    return ((riff, size, wave, fmt, n, encoding, rate, bits, tag, data) ==
            (b'RIFF', count-8, b'WAVE', b'fmt ', 16, 1, 44100, 16, b'data', count-44)
            and channels in (1, 2) and align == 2*channels and byte_rate == rate*align
            and data % align == 0 and data <= rate*align*3600)


class NativeAbort(ValueError):
    """A child process aborted before committing the score."""


def infer(engine, ios, mode, folder, progress):
    # Metal occasionally aborts a child during graph initialisation. Only
    # retry a score. A partially written set of stems must never be reused.
    high = 0

    def report(value):
        nonlocal high
        high = max(high, value)
        progress(high)

    try:
        return _infer_once(engine, ios, mode, folder, report)
    except NativeAbort:
        if mode == 'separate':
            raise
        return _infer_once(engine, ios, mode, folder, report)


def _infer_once(engine, ios, mode, folder, progress):
    env = {**os.environ, 'TMPDIR': str(folder) + '/', 'SAAJ_JOB_DIR': str(folder.resolve())}
    args = [engine, mode, folder/'input.wav', ios/'Models', folder]
    if (folder/'original.wav').exists():
        args.append(folder/'original.wav')
    if mode == 'ensemble':
        args.append(folder/'keyboard.wav')
    proc = subprocess.Popen(args,
                            cwd=ios, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                            stdin=subprocess.DEVNULL, bufsize=0)
    try:
        started = time.monotonic()
        last_update = 0
        value = 0
        partial = b''
        with selectors.DefaultSelector() as watch:
            watch.register(proc.stderr, selectors.EVENT_READ)
            while proc.poll() is None:
                if time.monotonic() - started > 3600:
                    raise TimeoutError()
                if watch.select(0.5):
                    chunk = os.read(proc.stderr.fileno(), 4096)
                    if chunk:
                        lines = (partial + chunk).split(b'\n')
                        partial = lines.pop()[-256:]
                        for line in lines:
                            if line.startswith(b'progress '):
                                try:
                                    value = min(.995, max(value, float(line[9:])))
                                except ValueError:
                                    pass
                now = time.monotonic()
                if now - last_update >= .5:
                    progress(value)
                    last_update = now
        if proc.returncode == -signal.SIGABRT:
            raise NativeAbort('Native analysis aborted')
        if proc.returncode:
            raise ValueError('Inference failed')
        return json.loads((folder/'result.json').read_bytes())
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        proc.stderr.close()


class Studio(BaseHTTPRequestHandler):
    # Avoid logging requests, local paths or audio. No CORS or redirects.
    def log_message(self, *_):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(75)

    def allowed(self):
        return self.headers.get('Host') == self.server.authority

    def headers_for(self, mime, length=None):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        if length is not None:
            self.send_header('Content-Length', str(length))
        self.end_headers()

    def do_GET(self):
        if not self.allowed():
            return self.send_error(403)
        path = unquote(urlsplit(self.path).path)
        file = self.server.assets.get('/index.html' if path == '/' else path)
        if file is None:
            return self.send_error(404)
        if file.name == 'index.html':
            marker = '<meta name="saaj-engine" content="' + self.server.version + '">'
            data = file.read_text().replace('</head>', marker + '\n</head>').encode()
            self.headers_for('text/html; charset=utf-8', len(data))
            self.wfile.write(data)
        else:
            self.headers_for(mimetypes.guess_type(file.name)[0] or 'application/octet-stream', file.stat().st_size)
            with file.open('rb') as src:
                shutil.copyfileobj(src, self.wfile)

    def emit(self, **obj):
        self.wfile.write((json.dumps(obj, allow_nan=False, separators=(',', ':')) + '\n').encode())

    def do_POST(self):
        if (not self.allowed() or self.headers.get('Origin') != self.server.origin
                or self.headers.get('X-Saaj-Engine') != self.server.version
                or self.headers.get('Content-Type') != 'audio/wav'
                or self.headers.get('Transfer-Encoding')):
            return self.send_error(403)
        mode = self.path.removeprefix('/_saaj/')
        if mode not in ROUTES or self.path != '/_saaj/' + mode:
            return self.send_error(404)
        try:
            count = int(self.headers.get('Content-Length', '0'))
            stem = int(self.headers.get('X-Saaj-Part-Bytes', '0'))
            keyboard = int(self.headers.get('X-Saaj-Keys-Bytes', '0'))
        except ValueError:
            return self.send_error(400)
        if stem and (mode in ('analyze','separate') or not 44 < stem <= LIMIT+44):
            return self.send_error(400)
        if mode == 'ensemble':
            if not stem or not 44 < keyboard <= LIMIT+44:
                return self.send_error(400)
        elif keyboard:
            return self.send_error(400)
        if not 44 < count-stem-keyboard <= LIMIT+44:
            return self.send_error(413)
        if not SLOTS.acquire(False):
            return self.send_error(503)
        try:
            with tempfile.TemporaryDirectory(prefix='saaj-inference-') as temp:
                folder = Path(temp)
                if shutil.disk_usage(folder).free < count*(20 if mode == 'separate' else 4) + 512*1024*1024:
                    return self.send_error(507)
                # Stems are transient. A second PCM stream supplies timing,
                # tonic and phrase context without a server-side track store.
                files = [('input.wav', stem or count)]
                if stem:
                    files.append(('original.wav', count-stem-keyboard))
                if keyboard:
                    files.append(('keyboard.wav', keyboard))
                frames = None
                for name, size in files:
                    header = self.rfile.read(44)
                    if not validate(header, size):
                        return self.send_error(400)
                    samples = (size-44)//struct.unpack_from('<H', header, 32)[0]
                    if frames is not None and abs(frames-samples) > 4410:
                        return self.send_error(400)
                    frames = samples
                    with (folder/name).open('wb') as wav:
                        wav.write(header)
                        left = size-44
                        while left:
                            chunk = self.rfile.read(min(256*1024, left))
                            if not chunk:
                                return
                            wav.write(chunk)
                            left -= len(chunk)
                self.headers_for('application/octet-stream')
                self.emit(progress=0)
                while not CORE.acquire(timeout=1):
                    self.emit(progress=0, queued=True)
                try:
                    result = infer(self.server.engine, self.server.ios, mode, folder,
                                   lambda f: self.emit(progress=f))
                except (ValueError, OSError, TimeoutError):
                    return self.emit(error='The iPhone engine could not complete this analysis.')
                finally:
                    CORE.release()
                if mode != 'separate':
                    self.emit(result=result)
                    return
                files = [folder/f'{i}.wav' for i in range(len(result))]
                for info, file in zip(result, files):
                    info['bytes'] = file.stat().st_size
                self.emit(parts=result)
                for file in files:
                    with file.open('rb') as data:
                        shutil.copyfileobj(data, self.wfile)
        except (BrokenPipeError, ConnectionResetError, socket.timeout):
            pass
        finally:
            SLOTS.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4173)
    parser.add_argument('--ios', type=Path, default=Path(os.getenv('VISMAAD_IOS_ROOT', ROOT.parent)))
    parser.add_argument('--engine', type=Path, help='Path to a built native engine. Otherwise build from the iOS checkout.')
    parser.add_argument('--origin', help='Exact public HTTPS origin behind a trusted reverse proxy')
    args = parser.parse_args()
    ios = args.ios.resolve()
    if args.origin:
        parsed = urlsplit(args.origin)
        if not parsed.netloc or parsed.username or args.origin != 'https://' + parsed.netloc:
            parser.error('Expected an exact HTTPS origin without a path.')
    for name in ('VocalMask', 'InstrumentMasks', 'Hybrid', 'BasicPitch'):
        data = ios/'Models'/(name+'.mlmodelc')/'weights'/'weight.bin'
        if not data.is_file() or data.stat().st_size < 1024:
            parser.error('Missing ' + name + ' weights in the iOS checkout. Check Git LFS.')
    with tempfile.TemporaryDirectory(prefix='saaj-host-') as tmp:
        if args.engine:
            engine = args.engine.resolve(strict=True)
        else:
            engine = Path(tmp)/'saaj-engine'
            subprocess.run(['bash', ios/'Checks/build-native-analysis.sh', engine], cwd=ios, check=True)
        with ThreadingHTTPServer(('127.0.0.1', args.port), Studio) as server:
            server.ios, server.engine = ios, engine
            server.assets = public_files()
            server.origin = args.origin or f'http://127.0.0.1:{server.server_port}'
            server.authority = urlsplit(server.origin).netloc
            version = hashlib.sha256(engine.read_bytes())
            for weights in sorted((ios/'Models').rglob('*.mlmodelc/weights/weight.bin')):
                with weights.open('rb') as stream:
                    for chunk in iter(lambda: stream.read(1024*1024), b''):
                        version.update(chunk)
            server.version = 'coreml-' + version.hexdigest()[:16]
            print(f'Saaj {server.version} at {server.origin}', flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == '__main__':
    main()
