"""Private queued preview. Temporary files use RAM or private scratch space. Exports expire after seven days or on manual deletion."""
import fcntl
import capcloud
import notifications
import hashlib, shutil, json, os, re, secrets, signal, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parent
CHUNK=4*1024**2
RESERVE=128*1024**2
OUTBOX=ROOT/'.pending-results'
OUTBOX.mkdir(mode=0o700,exist_ok=True)
PUSH_KEY=OUTBOX/".vapid.pem"
PUBLIC_KEY=notifications.public_key(PUSH_KEY)

def available(path):
    return max(0,shutil.disk_usage(path).free-RESERVE)

def scratch(size):
    # Small jobs can stay in tmpfs. Large ones can use the private data volume.
    ram=Path('/dev/shm')
    if ram.is_dir() and available(ram)>=max(1024**3,5*size):
        return ram
    return OUTBOX


def result_dir(token):
    return OUTBOX/hashlib.sha256(token.encode()).hexdigest()

def claim_storage():
    """One server per volume. Only incomplete jobs use these reserved names."""
    handle=(OUTBOX/'.server.lock').open('a')
    try:
        fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        for path in OUTBOX.iterdir():
            if (re.fullmatch(r'(splice|packing)-[a-z0-9_]{8}',path.name)
                    and not path.is_symlink() and path.is_dir()):
                shutil.rmtree(path)
    except Exception:
        handle.close()
        raise
    return handle

def archive_job(job):
    target=result_dir(job.token)
    with tempfile.TemporaryDirectory(dir=OUTBOX,prefix='packing-') as tmp:
        folder=Path(tmp)
        (folder/'meta.json').write_text(json.dumps(job.meta))
        if job.path.parent==OUTBOX:
            os.link(job.path/'result.zip',folder/'result.zip')
        else:
            if available(OUTBOX)<job.meta['size']: raise OSError('Insufficient storage')
            shutil.copyfile(job.path/'result.zip',folder/'result.zip')
        completed=time.time()
        os.utime(folder,(completed,completed))
        folder.rename(target)
    job.clear()

def read_part(folder,meta,body):
    offset=int(body)
    if not 0<=offset<meta['size']: return 400,{}
    with (folder/'result.zip').open('rb') as f:
        f.seek(offset)
        return 200,f.read(CHUNK)

RETENTION=7*24*3600
next_sweep=0

def expires_at(folder):
    # The atomic archive directory is never written to after publication.
    return int((folder.stat().st_mtime+RETENTION)*1000)

def purge_results():
    now=time.time()*1000
    for folder in OUTBOX.iterdir():
        if not re.fullmatch('[a-f0-9]{64}',folder.name) or folder.is_symlink():
            continue
        try:
            if folder.is_dir() and expires_at(folder)<=now:
                shutil.rmtree(folder)
        except OSError:
            print('Could not expire archive, retrying at next sweep',flush=True)

IDLE_SECONDS=60
lock=threading.RLock()
jobs={}
waiting=[]
current=None

def dispatch():
    global current
    while current is None and waiting:
        job=waiting.pop(0)
        current=job
        try:
            job.start()
        except OSError:
            job.stage='!Не удалось запустить монтаж'
            job.deadline=time.monotonic()+60
            current=None

class Job:
    def __init__(self, size, options):
        self.token=secrets.token_hex(32)
        self.size,self.options=size,options
        self.directory=tempfile.TemporaryDirectory(dir=scratch(size),prefix='splice-')
        self.path=Path(self.directory.name)
        self.offset=0
        self.stage="Загружаем видео"
        self.deadline=time.monotonic()+IDLE_SECONDS
        self.process=None
        self.meta=None
        self.subscription=None

    def clear(self):
        global current
        if self.process and self.process.poll() is None:
            try: os.killpg(self.process.pid,signal.SIGKILL)
            except ProcessLookupError: pass
            self.process.wait()
        jobs.pop(self.token,None)
        if self in waiting: waiting.remove(self)
        if current is self: current=None
        self.directory.cleanup()

    def start(self):
        self.stage="Подготовка"
        self.deadline=float("inf")
        self.process=subprocess.Popen(
            [str(ROOT/'.venv/bin/python'),str(ROOT/'process_video.py'),json.dumps(self.options)],
            cwd=self.path, stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            start_new_session=True,text=True,
            env=dict(os.environ,TMPDIR=str(self.path),HF_HUB_OFFLINE='1',OMP_NUM_THREADS='2'))
        threading.Thread(target=self.monitor,daemon=True).start()

    def monitor(self):
        global current
        for line in self.process.stdout:
            self.stage=line.strip()
        code=self.process.wait()
        with lock:
            if self is not current: return
            current=None
            if not code:
                try:
                    self.meta=json.loads((self.path/'meta.json').read_text())
                    if not (self.path/'result.zip').is_file(): code=1
                except (OSError,ValueError): code=1
            if code:
                self.meta=None
                self.directory.cleanup()
                if not self.stage.startswith('!'):
                    self.stage='!Монтаж не завершён · Проверьте формат или выберите более короткий ролик'
                self.deadline=min(self.deadline,time.monotonic()+20)
            else:
                self.meta['uploaded']=self.size
                try:
                    archive_job(self)
                except OSError:
                    self.meta['temporary']=True
                    self.meta['expiresAt']=int((time.time()+RETENTION)*1000)
                    self.deadline=time.monotonic()+RETENTION

            dispatch()
        if not code and self.subscription:
            notifications.send(PUSH_KEY,self.subscription)

def expire():
    global next_sweep
    with lock:
        if time.monotonic()>=next_sweep:
            purge_results()
            next_sweep=time.monotonic()+60
        for job in list(jobs.values()):
            if time.monotonic()>=job.deadline: job.clear()
        dispatch()
        if current and current.process and current.process.poll() is None and not available(current.path):
            # Leave room for the OS and expose the error to the returning client.
            current.stage='!Недостаточно свободного места для монтажа на сервере'
            try: os.killpg(current.process.pid,signal.SIGKILL)
            except ProcessLookupError: pass

def api(route, token, body, offset=None):
    global current
    with lock:
        expire()
        if route=='/begin':
            if sum(j.offset<j.size for j in jobs.values())>=2:
                return 429,{'error':'Ожидание загрузки'}
            opts=json.loads(body)
            sub=opts.pop('subscription',None)
            if sub is not None: notifications.validate(sub)
            size=opts.pop('size')
            ui=opts.pop('uiLanguage','ru')
            if ui not in ('ru','en'): raise ValueError
            language=opts.pop('language','auto')
            if language not in ('auto','ru','de','ru-de'): raise ValueError
            ranges={'speed':(.5,2),'pause':(.2,3),'keep':(0,1),'strength':(1,40),'gain':(1,20)}
            opts.pop('embed',None)  # Older PWA clients
            flags={'cut','denoise','level'}
            for k,v in dict(keep=.15,pause=.35,strength=18,denoise=False,level=True,gain=8).items():
                opts.setdefault(k,v)
            if (type(size)!=int or size<=0 or set(opts)!=set(ranges)|flags
                or any(type(opts[k])!=bool for k in flags)
                or any(type(opts[k]) not in (int,float) or not lo<=opts[k]<=hi
                       for k,(lo,hi) in ranges.items())):
                raise ValueError
            if ui=='en': opts['uiLanguage']=ui
            if language!='auto': opts['language']=language
            target=scratch(size)
            reserved=sum(j.size-j.offset for j in jobs.values() if j.path.parent==target)
            if size+reserved>available(target):
                return 507,{'error':'На сервере недостаточно места для загрузки видео'}
            job=Job(size,opts)
            job.subscription=sub
            jobs[job.token]=job
            return 200,{'token':job.token}
        if re.fullmatch('[a-f0-9]{64}',token):
            folder=result_dir(token)
            if folder.is_dir() and not folder.is_symlink():
                deadline=expires_at(folder)
                if deadline<=time.time()*1000:
                    shutil.rmtree(folder)
                    return 404,{'error':'Срок хранения истёк'}
                # Older clients send /clear automatically after saving locally.
                if route=='/clear': return 200,{}
                if route in ('/delete','/cancel'):
                    shutil.rmtree(folder)
                    return 200,{}
                meta=json.loads((folder/'meta.json').read_text())
                meta['expiresAt']=deadline
                if route=='/part': return 409,{'offset':meta.get('uploaded')}
                if route=='/status': return 200,{'stage':'Монтаж готов','meta':meta}
                if route=='/result': return read_part(folder,meta,body)
        j=jobs.get(token)
        if not j or not secrets.compare_digest(token,j.token):
            return 404,{'error':'Соединение прервано · Выберите файл заново'}
        if j.offset<j.size and route=='/part':
            j.deadline=time.monotonic()+IDLE_SECONDS
        if route in ('/clear','/cancel'):
            j.clear()
            dispatch()
            return 200,{}
        if route=='/status':
            return 200,{'stage':j.stage,'meta':j.meta,'uploading':j.offset<j.size,'offset':j.offset}
        if route=='/part' and offset is not None and int(offset)!=j.offset:
            return 409,{'offset':j.offset,'error':'Позиция загрузки изменилась'}
        if route=='/part' and not j.process and body and j.offset+len(body)<=j.size:
            if len(body)>available(j.path):
                j.clear()
                return 507,{'error':'Закончилось место для загрузки видео'}
            try:
                with (j.path/'source.mov').open('ab') as f: f.write(body)
                j.offset+=len(body)
                if j.offset==j.size:
                    j.deadline=float('inf')
                    j.stage='В очереди'
                    waiting.append(j)
                    dispatch()
            except Exception:
                j.clear()
                raise
            return 200,{'offset':j.offset}
        if route=='/result' and j.meta:
            return read_part(j.path,j.meta,body)
        return 400,{}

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
        if self.path=='/push-key': return self.reply(200,{'key':PUBLIC_KEY})
        if self.path.startswith(('/capcut/callback?', '/capcut/login?')):
            result=capcloud.callback(self.path)
            if result and result.startswith('https://'):
                self.send_response(302)
                self.send_header('Location',result)
                self.send_header('Cache-Control','no-store')
                self.send_header('Referrer-Policy','no-referrer')
                self.end_headers()
                return
            return self.reply(200,(result or 'Ссылка устарела / Link expired').encode(),'text/plain; charset=utf-8')
        routes={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),'/style.css':('style.css','text/css')}
        routes.update({
            '/i18n.js':('i18n.js','text/javascript; charset=utf-8'),
            '/en.webmanifest':('en.webmanifest','application/manifest+json; charset=utf-8'),
            '/capcut.js':('capcut.js','text/javascript'),
            '/export.js':('export.js','text/javascript'),
            '/favicon.svg':('favicon.svg','image/svg+xml'),
            '/favicon.ico':('favicon.ico','image/x-icon'),
            '/manifest.webmanifest':('manifest.webmanifest','application/manifest+json; charset=utf-8'),
            '/sw.js':('sw.js','text/javascript; charset=utf-8'),
            **{'/'+name:(name,'image/png') for name in (
                'icon-192.png','icon-512.png','icon-maskable.png','apple-touch-icon.png')},
        })
        entry=routes.get(self.path.split('?')[0])
        if not entry: return self.reply(404,{})
        web=ROOT/'web'
        data=(web/entry[0]).read_bytes()
        if entry[0] in ('sw.js','index.html'):
            # Changing any shell file triggers a new worker and an isolated cache.
            digest=hashlib.sha256((web/'sw.js').read_bytes())
            for asset in ('index.html','style.css','app.js','i18n.js','en.webmanifest','capcut.js','export.js','favicon.svg','favicon.ico','manifest.webmanifest'):
                digest.update(hashlib.sha256((web/asset).read_bytes()).digest())
            # A manual refresh must bypass even an older controlling service worker.
            fresh=re.fullmatch(r'/\?fresh=([a-zA-Z0-9_-]{1,64})',self.path)
            if fresh:
                data=data.replace(b'?v=__BUILD__',b'?v=__BUILD__&amp;fresh='+fresh[1].encode())
            data=data.replace(b'__BUILD__',digest.hexdigest()[:20].encode())
        self.reply(200,data,entry[1])
    do_HEAD=do_GET
    def do_POST(self):
        if self.headers.get('X-Edit')!='1' or self.headers.get('Sec-Fetch-Site','same-origin')!='same-origin':
            return self.reply(403,{})
        try:
            self.connection.settimeout(45)
            n=int(self.headers.get('Content-Length','0'))
            if not 0<=n<=(CHUNK if self.path in ('/part','/capcut/part','/capcut/save') else 4096 if self.path=='/begin' else 1024): raise ValueError
            data=self.rfile.read(n)
            if len(data)!=n: raise ValueError
            if self.path.startswith('/capcut/'):
                return self.reply(*capcloud.handle(self.path,self.headers.get('X-Job',''),data,
                    self.headers.get('Origin',''),self.headers.get('X-Offset'),self.headers.get('X-UI-Language')=='en'))
            code,result=api(self.path,self.headers.get('X-Job',''),data,self.headers.get('X-Offset'))
        except (ValueError,KeyError,TypeError,AttributeError): return self.reply(400,{})
        except OSError: return self.reply(507,{'error':'Не удалось записать файл · Проверьте свободное место на сервере'})
        self.reply(code,result,'application/octet-stream' if isinstance(result,bytes) else 'application/json')

class Server(ThreadingHTTPServer):
    def service_actions(self):
        expire()
        capcloud.expire()

if __name__=='__main__':
    server=Server((os.getenv('HOST','127.0.0.1'),int(os.getenv('PORT',3000))),Handler)
    storage_lock=claim_storage()
    expire()
    signal.signal(signal.SIGTERM,lambda *_:exit())
    try: server.serve_forever()
    finally:
        with lock:
            for job in list(jobs.values()): job.clear()
