"""Private one-job preview. All media stays in the worker's temporary RAM disk."""
import json, os, re, secrets, signal, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parent
CHUNK=4*1024**2
LIMIT=200*1024**2
# No lifetime limit while a tab is polling. Reap disconnected workers.
IDLE_SECONDS=60
lock=threading.RLock()
current=None

class Job:
    def __init__(self, size, options):
        self.token=secrets.token_hex(32)
        self.size,self.options=size,options
        self.directory=tempfile.TemporaryDirectory(dir='/dev/shm',prefix='splice-')
        self.path=Path(self.directory.name)
        self.offset=0
        self.stage="Загружаем видео"
        self.deadline=time.monotonic()+IDLE_SECONDS
        self.process=None
        self.meta=None

    def clear(self):
        global current
        if self.process and self.process.poll() is None:
            try: os.killpg(self.process.pid,signal.SIGKILL)
            except ProcessLookupError: pass
            self.process.wait()
        self.directory.cleanup()
        if current is self: current=None

    def start(self):
        self.process=subprocess.Popen(
            [str(ROOT/'.venv/bin/python'),str(ROOT/'process_video.py'),json.dumps(self.options)],
            cwd=self.path, stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            start_new_session=True,text=True,
            env=dict(os.environ,TMPDIR=str(self.path),HF_HUB_OFFLINE='1',OMP_NUM_THREADS='2'))
        threading.Thread(target=self.monitor,daemon=True).start()

    def monitor(self):
        for line in self.process.stdout:
            self.stage=line.strip()
        code=self.process.wait()
        with lock:
            if self is not current: return
            if code:
                self.directory.cleanup()
                if not self.stage.startswith('!'):
                    self.stage='!Монтаж не завершён. Проверьте формат или выберите более короткий ролик.'
                self.deadline=min(self.deadline,time.monotonic()+20)
            else:
                self.meta=json.loads((self.path/'meta.json').read_text())

def expire():
    with lock:
        if current and time.monotonic()>=current.deadline: current.clear()

def api(route, token, body):
    global current
    with lock:
        expire()
        if route=='/begin':
            if current: return 409,{'error':'Уже идёт монтаж. Завершите его в другой вкладке или дождитесь очистки.'}
            opts=json.loads(body)
            size=opts.pop('size')
            ranges={'speed':(.5,2),'pause':(.2,3),'keep':(0,1),'strength':(1,40),'gain':(1,20)}
            flags={'cut','denoise','level'}
            for k,v in dict(keep=.15,pause=.35,strength=18,denoise=False,level=True,gain=20).items():
                opts.setdefault(k,v)
            if (type(size)!=int or not 0<size<=LIMIT or set(opts)!=set(ranges)|flags
                or any(type(opts[k])!=bool for k in flags)
                or any(type(opts[k]) not in (int,float) or not lo<=opts[k]<=hi
                       for k,(lo,hi) in ranges.items())):
                raise ValueError
            current=Job(size,opts)
            return 200,{'token':current.token}
        j=current
        if not j or not secrets.compare_digest(token,j.token):
            return 404,{'error':'Соединение прервано. Выберите файл заново.'}
        if not j.stage.startswith('!'):
            j.deadline=time.monotonic()+IDLE_SECONDS
        if route=='/clear':
            j.clear()
            return 200,{}
        if route=='/status':
            return 200,{'stage':j.stage,'meta':j.meta}
        if route=='/part' and not j.process and body and j.offset+len(body)<=j.size:
            try:
                with (j.path/'source.mov').open('ab') as f: f.write(body)
                j.offset+=len(body)
                if j.offset==j.size: j.start()
            except Exception:
                j.clear()
                raise
            return 200,{'offset':j.offset}
        if route=='/result' and j.meta:
            offset=int(body)
            if 0<=offset<j.meta['size']:
                with (j.path/'result.zip').open('rb') as f:
                    f.seek(offset)
                    block=f.read(CHUNK)
                if offset+len(block)==j.meta['size']:
                    j.clear()
                return 200,block
        raise ValueError

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,code,data,mime='application/json'):
        if not isinstance(data,bytes): data=json.dumps(data).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','private, no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; manifest-src 'self'; worker-src 'self'; style-src 'self'; media-src blob:; connect-src 'self'; img-src 'self' data: https://raw.githubusercontent.com/kisspeeker/skleyka/ade4b4e76162e57897b3b391dc3b5b9969a3d72b2ae6508b57270ea978710efd/web/; base-uri 'none'; form-action 'none'")
        self.end_headers()
        if self.command!='HEAD': self.wfile.write(data)
    def do_GET(self):
        routes={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css')}
        routes.update({
            '/favicon.svg':('favicon.svg','image/svg+xml'),
            '/favicon.ico':('favicon.ico','image/x-icon'),
            '/manifest.webmanifest':('manifest.webmanifest','application/manifest+json; charset=utf-8'),
            '/sw.js':('sw.js','text/javascript; charset=utf-8'),
            **{'/'+name:(name,'image/png') for name in (
                'icon-192.png','icon-512.png','icon-maskable.png','apple-touch-icon.png')},
        })
        entry=routes.get(self.path.split('?')[0])
        if not entry: return self.reply(404,{})
        self.reply(200,(ROOT/'web'/entry[0]).read_bytes(),entry[1])
    do_HEAD=do_GET
    def do_POST(self):
        if self.headers.get('X-Edit')!='1' or self.headers.get('Sec-Fetch-Site','same-origin')!='same-origin':
            return self.reply(403,{})
        try:
            self.connection.settimeout(45)
            n=int(self.headers.get('Content-Length','0'))
            if not 0<=n<=(CHUNK if self.path=='/part' else 1024): raise ValueError
            data=self.rfile.read(n)
            if len(data)!=n: raise ValueError
            code,result=api(self.path,self.headers.get('X-Job',''),data)
        except (ValueError,KeyError,TypeError,AttributeError): return self.reply(400,{})
        except OSError: return self.reply(503,{'error':'Недостаточно временной памяти. Попробуйте файл поменьше.'})
        self.reply(code,result,'application/octet-stream' if isinstance(result,bytes) else 'application/json')

class Server(ThreadingHTTPServer):
    def service_actions(self): expire()

if __name__=='__main__':
    server=Server((os.getenv('HOST','127.0.0.1'),int(os.getenv('PORT',3000))),Handler)
    signal.signal(signal.SIGTERM,lambda *_:exit())
    try: server.serve_forever()
    finally:
        with lock:
            if current: current.clear()
