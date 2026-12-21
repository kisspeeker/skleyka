"""One-shot CapCut exports. Browser receives a random job capability, never OAuth tokens."""
import base64, hashlib, io, json, os, re, secrets, shutil, subprocess, tempfile, threading, time, zipfile
from pathlib import Path
from urllib.parse import urlencode, urlsplit, parse_qs
from urllib.request import Request, urlopen
from urllib.error import HTTPError

API='https://www.capcut.com/api/external_mcp'
BUNDLE='https://sf16-sg.tiktokcdn.com/obj/eden-sg/962370eh7nupenuhbo/capcut_codex_plugin/plugins_v39.zip'
SHA='e17e0d2160516e26684a1f6d72a41825fa3f32aca71883b992ccddd8f5743d4b'
LOCAL='http://127.0.0.1:3000'
jobs={}
lock=threading.Lock()

def post(path, data, token=None, form=False):
    headers={'Content-Type':'application/x-www-form-urlencoded' if form else 'application/json'}
    if token:
        headers.update(Authorization='Bearer '+token,Accept='application/json, text/event-stream')
    body=urlencode(data) if form else json.dumps(data)
    with urlopen(Request(API+path,body.encode(),headers),timeout=80) as res:
        raw=res.read().decode()
    if raw.startswith(('event:', 'data:')):
        raw=next(line[5:] for line in raw.splitlines() if line.startswith('data:'))
    return json.loads(raw)

def call(job,name,**params):
    params['platform']='web'
    rpc=post('',dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name=name,arguments=params)),job['token'])
    result=rpc['result']
    if result.get('isError'): raise ValueError()
    return result.get('structuredContent') or json.loads(result['content'][0]['text'])

def field(obj,key):
    if isinstance(obj,dict):
        if obj.get(key): return obj[key]
        obj=list(obj.values())
    if isinstance(obj,list):
        for item in obj:
            found=field(item,key)
            if found: return found

def uploader():
    with urlopen(BUNDLE,timeout=30) as res:
        bundle=zipfile.ZipFile(io.BytesIO(res.read(16000000)))
    script=bundle.read('plugins/codex/skills/capcut-upload/scripts/capcut-upload.mjs')
    if hashlib.sha256(script).hexdigest()!=SHA: raise ValueError()
    return script

def publish(job,draft):
    try:
        folder=Path(job['tmp'].name)
        video=folder/'preview.mp4'
        script=folder/'upload.mjs'
        script.write_bytes(uploader())
        job['status']='Получаем разрешение CapCut'
        session=field(call(job,'start_stdraft_session'),'session_id')
        if not session: raise ValueError()
        ticket=field(call(job,'capcut_asset_upload_credential',version=3,
                          files=[dict(file_name=video.name,size_bytes=video.stat().st_size)]),'upload_ticket')
        if not ticket: raise ValueError()
        job['status']='Отправляем видео в CapCut'
        result=subprocess.run(['node',str(script),'--file',str(video),'--client-id','video-1',
                               '--upload-ticket-stdin','--json'],input=ticket+'\n',text=True,
                              capture_output=True,timeout=3600,env={'PATH':os.environ['PATH']})
        upload=json.loads(result.stdout)
        vid=field(upload,'vid')
        if not vid or not field(upload,'setPublic')['success']: raise ValueError()
        job['status']='Сохраняем проект'
        for seg in draft['segments']:
            if seg['type']=='VIDEO': seg['attributes']['source']='vid://'+vid
        state=call(job,'check_stdraft_state',session_id=session,local_package_id='')
        if field(state,'server_package_id'): raise ValueError()
        saved=call(job,'push_stdraft_snapshot',session_id=session,base_package_id='',
                   stdraft_json=json.dumps(draft,ensure_ascii=False),include_stdraft=False)
        link=field(saved,'web_editor_url')
        url=urlsplit(link or '')
        if url.scheme!='https' or url.hostname not in ('www.capcut.com','www.capcutw.us','capcut.com'): raise ValueError()
        job['url']=link
    except Exception:
        job['error']='Сбой на этапе «'+job['status']+'» · Проверьте CapCut перед повтором'
    finally:
        job.pop('token',None)
        job['tmp'].cleanup()
        job['expires']=time.monotonic()+900
        job['busy']=False

def expire():
    with lock:
        for key,j in list(jobs.items()):
            if not j.get('busy') and j['expires']<time.monotonic():
                jobs.pop(key)
                if 'tmp' in j: j['tmp'].cleanup()

def start(origin,english=False):
    local=os.getenv('CAPCUT_LOOPBACK')=='1' or origin==LOCAL
    if not local and not re.fullmatch(r'https://[a-zA-Z0-9.-]+(:[0-9]+)?',origin): raise ValueError()
    redirect=(LOCAL if local else origin)+'/capcut/callback'
    client=post('/oauth/register',dict(client_name='Skleyka',redirect_uris=[redirect],
                grant_types=['authorization_code'],response_types=['code'],token_endpoint_auth_method='none'))
    verifier=secrets.token_urlsafe(48)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    state,key=secrets.token_urlsafe(),secrets.token_urlsafe()
    auth=API+'/oauth/authorize?'+urlencode(dict(response_type='code',client_id=client['client_id'],
        redirect_uri=redirect,state=state,scope='capcut:mcp',code_challenge=challenge,code_challenge_method='S256'))
    alias=secrets.token_hex(5)
    with lock:
        if len(jobs)>=12: raise ValueError()
        jobs[key]=dict(english=english,alias=alias,state=state,verifier=verifier,client=client['client_id'],redirect=redirect,
            pair=local and origin!=LOCAL,expires=time.monotonic()+600,status='Ожидаем вход в CapCut',auth=auth)
    if local and origin!=LOCAL: return dict(key=key,laptop=LOCAL+'/capcut/login?id='+alias)
    return dict(key=key,auth=auth)

def callback(path):
    query=parse_qs(urlsplit(path).query)
    with lock:
        if path.startswith('/capcut/login?'):
            alias=query.get('id',[''])[0]
            return next((j['auth'] for j in jobs.values() if j.get('pair') and 'state' in j and j['alias']==alias),None)
        job=next((j for j in jobs.values() if j.get('state')==query.get('state',[''])[0]),None)
        if not job: return None
        del job['state']
    try:
        token=post('/oauth/token',dict(grant_type='authorization_code',code=query['code'][0],
            client_id=job['client'],redirect_uri=job['redirect'],code_verifier=job['verifier']),form=True)['access_token']
        if job['pair']:
            job['pin']=str(secrets.randbelow(900000)+100000)
            job['token']=token
            if job['english']: return 'Enter '+job['pin']+' on the device where you started the export · Keep this code private'
            return 'Введите код '+job['pin']+' на устройстве, где начали экспорт · Никому не сообщайте код'
        job['token']=token
        if job['english']: return 'Signed in · Return to SQLEYQA'
        return 'Вход выполнен · Вернитесь в Склейку'
    except Exception:
        job['error']='Не удалось войти в CapCut'
        return 'Could not sign in to CapCut' if job['english'] else job['error']

def handle(path,key,data,origin,offset,english=False):
    try:
        if path=='/capcut/start': return 200,start(origin,english)
        with lock:
            j=jobs[key]
            if path=='/capcut/status':
                return 200,dict(status=j['status'],pair='pin' in j,ready='token' in j and 'pin' not in j,url=j.get('url'),error=j.get('error'))
            if 'token' not in j or j.get('started'): raise ValueError()
            if 'pin' in j:
                if path!='/capcut/pair' or not secrets.compare_digest(data,j['pin'].encode()):
                    jobs.pop(key)
                    return 403,dict(error='Неверный код · Начните экспорт заново')
                del j['pin']
                return 200,{}
            j['expires']=time.monotonic()+900
            if path=='/capcut/part':
                if 'tmp' not in j: j['tmp']=tempfile.TemporaryDirectory()
                with open(Path(j['tmp'].name)/'preview.mp4','ab') as f:
                    if int(offset)!=f.tell() or shutil.disk_usage(j['tmp'].name).free<len(data)+134217728: raise ValueError()
                    f.write(data)
            elif path=='/capcut/save' and 'tmp' in j:
                draft=json.loads(data)
                if not draft['segments']: raise ValueError()
                j.update(started=True,busy=True,status='Подготавливаем загрузку')
                threading.Thread(target=publish,args=(j,draft),daemon=True).start()
            else: raise ValueError()
            return 200,{}
    except HTTPError as exc:
        if exc.code==400 and b'invalid_redirect_uri' in exc.read():
            return 403,dict(error='CapCut отклонил адрес этого стенда · Для входа нужен локальный стенд на ноутбуке')
    except Exception:
        pass
    return 400,dict(error='Сбой подключения к CapCut · Проверьте доступ и свободное место')
