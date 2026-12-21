'use strict';
const $=id=>document.getElementById(id);
const player=$('player'),pick=$('pick'),drop=$('drop'),go=$('go');
let chart,file,links=[],renderStats=null;
const link=blob=>{const url=URL.createObjectURL(blob);links.push(url);return url};
function free(){
  clearCapcut();
  chart=null;
  renderStats=null;
  player.textTracks.onaddtrack=null;
  player.querySelectorAll('track').forEach(t=>t.remove());
  $('wave').getContext('2d').clearRect(0,0,$('wave').width,$('wave').height);
  $('stats').textContent='';
  player.pause();player.removeAttribute("src");player.load();
  $('srt').hidden=true;
  $('srt').removeAttribute('href');
  $('zip').removeAttribute('href');
  links.forEach(url=>URL.revokeObjectURL(url));links=[];
  file=null;pick.value='';$('name').textContent='';
}
function mode(state){
  $('fileRow').hidden=state==='done';
  $('timeline').hidden=state!=='done';
  drop.hidden=state!=='empty';
  $('chosen').hidden=state==='empty';
  $('settings').hidden=$('submitBar').hidden=state==='done';
  $('clear').hidden=state!=='done';
  $('result').hidden=state!=='done';$('replace').hidden=state==='done';
  go.disabled=state!=='chosen';
  player.setAttribute('aria-label',t(state==='done'?'Монтаж':'Исходник'));
}
function clearServer(job){
  if(!job?.token)return Promise.resolve();
  return fetch('/clear',{method:'POST',headers:{'X-Edit':'1','X-Job':job.token},body:'',keepalive:true}).catch(()=>{});
}
new MutationObserver(()=>{
  if($('error').textContent)$('error').scrollIntoView({block:'start'});
}).observe($('error'),{childList:true});
const pendingKey='skleyka.pending';
let openedId=null,expiryTimer;
const week=7*24*60*60*1000;
const expiresAt=(id,item)=>item.meta?.expiresAt??Number(id)+week;
function storeResult(action,key,value){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('skleyka',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('exports');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('exports',action.startsWith('get')?'readonly':'readwrite');
      const store=tx.objectStore('exports');
      if(action==='prune'){
        const entries=[],removed=[];
        let next=Infinity;
        const cursor=store.openCursor();
        cursor.onsuccess=()=>{
          const entry=cursor.result;
          if(!entry)return;
          const end=expiresAt(entry.key,entry.value);
          if(end<=Date.now()){
            entry.delete();
            removed.push(entry.key);
          }else{
            entries.push({id:entry.key,end});
            next=Math.min(next,end);
          }
          entry.continue();
        };
        tx.oncomplete=()=>resolve({entries,removed,next});
        tx.onabort=()=>reject(tx.error);
        db.close();
        return;
      }
      const op=action==='put'?store.put(value,key):store[action](key);
      tx.oncomplete=()=>resolve(op.result);
      tx.onabort=()=>reject(tx.error);
      db.close();
    };
  });
}
function limitHistory(expanded){
  const count=$('saved').childElementCount;
  const more=$('more');
  more.hidden=count<=2;
  expanded=expanded&&!more.hidden;
  more.setAttribute('aria-expanded',String(expanded));
  more.textContent=expanded?t('Свернуть'):t('Все')+' ('+count+')';
  $('saved').classList.toggle('expanded',expanded);
}
$('more').onclick=()=>limitHistory($('more').getAttribute('aria-expanded')!=='true');
async function library(){
  const {entries,removed,next}=await storeResult('prune');
  for(const id of removed){
    try{localStorage.removeItem('skleyka.name.'+id)}catch{}
  }
  if(openedId!==null&&!entries.some(entry=>entry.id===openedId))reset();
  clearTimeout(expiryTimer);
  if(Number.isFinite(next))expiryTimer=setTimeout(refreshLibrary,Math.max(0,Math.min(week,next-Date.now())));
  $('library').hidden=!entries.length;
  updateQueue();
  $('saved').replaceChildren();
  for(const {id,end} of entries.reverse()){
    const row=document.createElement('div'),open=document.createElement('button'),del=document.createElement('button');
    open.textContent=new Date(id).toLocaleString(english?'en-GB':'ru-RU');
    try{
      const name=localStorage.getItem('skleyka.name.'+id);
      if(name)open.textContent=name+' · '+open.textContent;
    }catch{}
    const expiry=document.createElement('small');
    expiry.textContent=t('Хранение до')+' '+new Date(end).toLocaleDateString(english?'en-GB':'ru-RU');
    open.append(expiry);
    open.onclick=async()=>{
      if(file&&!confirm(t('Открыть монтаж и сбросить выбранное видео?')))return;

      const item=await storeResult('get',id);
      if(!item||expiresAt(id,item)<=Date.now())return refreshLibrary();
      reset();openedId=id;finish(item.archive,item.meta);
    };
    del.textContent=t('Удалить');
    del.onclick=async()=>{
      const item=await storeResult('get',id);
      if(!item||!confirm(t(item.token?'Удалить монтаж с устройства и сервера?':'Удалить монтаж с устройства?')))return;
      if(item.token){
        try{
          const res=await fetch('/delete',{method:'POST',redirect:'error',
            headers:{'X-Edit':'1','X-Job':item.token}});
          if(!res.ok&&res.status!==404)throw Error();
          if(!res.headers.get('content-type')?.includes('application/json'))throw Error();
        }catch{
          label($('error'),'Не удалось удалить монтаж с сервера');
          return;
        }
      }
      await storeResult('delete',id);
      try{localStorage.removeItem('skleyka.name.'+id)}catch{}
      if(openedId===id)reset();
      await library();
    };
    row.append(open,del);$('saved').append(row);
  }
  limitHistory($('more').getAttribute('aria-expanded')==='true');
}
function reset(message=''){
  openedId=null;
  free();mode('empty');label($('error'),message);
}
function choose(f){
  if(!f)return;
  reset();
  if(!/\.(mov|mp4)$/i.test(f.name)||!f.size){
    label($('error'),'Поддерживаются MP4 и MOV');return;
  }
  file=f;player.src=link(f);$('name').textContent=f.name;mode('chosen');
}
drop.onclick=$('replace').onclick=()=>pick.click();
pick.onchange=()=>choose(pick.files[0]);
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=e=>{e.preventDefault();drop.ondragleave();choose(e.dataTransfer.files[0])};
$('cut').onchange=()=>{$('tuning').hidden=!$('cut').checked};
$('denoise').onchange=()=>{$('sound').hidden=!$('denoise').checked};
$('language').onchange=()=>{$('alsoGerman').hidden=$('language').value!=='ru'};
$('level').onchange=()=>{$('levelSettings').hidden=!$('level').checked};
$('clear').onclick=()=>{reset()};

function finish(archive,meta){
  free();mode('done');
  const slice=(name,type)=>archive.slice(...meta.files[name],type);
  // Keep playable media separate from binary download links for mobile Safari.
  $('zip').href=link(archive.slice(0,archive.size,'application/octet-stream'));
  // Safari exposes mov_text natively. Keep only our cross-browser VTT visible.
  if(meta.embedded){
    player.textTracks.onaddtrack=({track})=>{
      if(track!==player.querySelector('track')?.track)track.mode='disabled';
    };
  }
  player.src=link(slice('preview.mp4','video/mp4'));
  prepareCapcut(archive,meta);
  if(meta.files['captions.srt']){
    $('srt').href=link(slice('captions.srt','application/octet-stream'));
    let name='';
    try{if(openedId)name=localStorage.getItem('skleyka.name.'+openedId)||''}catch{}
    $('srt').download=(name.replace(/\.[^.]+$/,'')||'captions')+'.srt';
    $('srt').hidden=false;
    const url=player.src;
    slice('captions.srt','text/plain').text().then(text=>{
      if(url!==player.src)return;
      const track=document.createElement('track');
      track.kind='subtitles';track.label=t('Субтитры');track.srclang=meta.language||'und';
      const vtt='WEBVTT\n\n'+text.replace(/(\d\d:\d\d:\d\d),(\d{3})/g,'$1.$2');
      track.src=link(new Blob([vtt],{type:'text/vtt'}));
      player.append(track);track.track.mode='showing';
    });
  }
  makeChart(meta);
  // Count only removed source ranges, independently of playback speed.
  let cursor=0,removed=0,count=0;
  for(const [start,end] of [...meta.spans,[meta.original,meta.original]]){
    if(start-cursor>1e-6){removed+=start-cursor;count++}
    cursor=end;
  }
  renderStats=()=>{
    if(english){
      $('stats').textContent=fmt(meta.original)+' → '+fmt(meta.duration)+' s · Clips: '+meta.count+
        (count?'\nRemoved: '+count+(count===1?' section':' sections')+' · '+fmt(removed)+' s':'')+
        (meta.noise?' · Noise reduced':'');
      return;
    }
    const noun=count%100>=11&&count%100<=14?'участков':
      count%10===1?'участок':[2,3,4].includes(count%10)?'участка':'участков';
    $('stats').textContent=fmt(meta.original)+' → '+fmt(meta.duration)+' с · Клипов: '+meta.count+
      (count?'\nВырезано: '+count+' '+noun+' · '+fmt(removed)+' с':'');
    if(meta.noise)$('stats').textContent+=' · Звук очищен';
  };
  renderStats();
}
const tasks=new Map();
let uploads=0,lastId=0;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const prefix='skleyka.job.';
function remember(job){
  const {id,name,token}=job;
  try{localStorage.setItem(prefix+id,JSON.stringify({id,name,token}));job.persisted=true}catch{job.persisted=false}
}
function forget(job){
  try{
    localStorage.removeItem(prefix+job.id);
    if(JSON.parse(localStorage.getItem(pendingKey))?.token===job.token)localStorage.removeItem(pendingKey);
  }catch{}
}
function updateQueue(){
  $('queue').hidden=!tasks.size&&$('library').hidden;
  const loading=[...tasks.values()].some(j=>j.source&&!j.failed);
  label($('hint'),loading?'Не закрывайте приложение во время загрузки':
    [...tasks.values()].some(j=>j.persisted===false&&!j.failed)?'Не удалось сохранить доступ к монтажу — не закрывайте приложение':'');
}
function removeTask(job){
  forget(job);
  job.row.remove();
  tasks.delete(job.id);
  updateQueue();
}
function enqueue(job){
  job.abort=new AbortController();
  const row=document.createElement('div');
  row.className='task';
  const info=document.createElement('div'),name=document.createElement('strong');
  const status=document.createElement('small');
  name.textContent=job.name||new Date(job.id).toLocaleString(english?'en-GB':'ru-RU');
  status.className='working';
  info.append(name,status);
  const cancel=document.createElement('button'),retry=document.createElement('button');
  label(cancel,'Отменить');
  label(retry,'Продолжить');
  retry.hidden=true;
  row.append(info,retry,cancel);
  $('tasks').append(row);
  Object.assign(job,{row,cancel,retry,stage(message){
    label(status,message.split('\t')[0]);
    status.classList.toggle('working',!job.failed && retry.hidden && !job.abort.signal.aborted);
  }});
  tasks.set(job.id,job);
  job.stage(job.source?'Ожидание загрузки':'Проверяем монтаж');
  cancel.onclick=async()=>{
    if(job.finished){removeTask(job);return}
    job.abort.abort();
    retry.hidden=true;
    cancel.disabled=true;
    job.stage('Отменяем');
    try{
      if(job.token){
        const res=await fetch('/cancel',{method:'POST',redirect:'error',headers:{'X-Edit':'1','X-Job':job.token}});
        if(!res.headers.get('content-type')?.includes('application/json')||(!res.ok&&res.status!==404))throw Error();
      }
      removeTask(job);
    }catch{job.stage('Не удалось отменить');cancel.disabled=false}
  };
  retry.onclick=()=>{
    retry.hidden=true;job.failed=false;job.retryable=false;
    if(job.source){
      job.started=false;
      job.stage('Ожидание загрузки');
      updateQueue();
      pump();
    }else{
      job.stage('Проверяем монтаж');
      runJob(job);
    }
  };
  updateQueue();
  if(job.source)pump();else runJob(job);
}
function pump(){
  for(const job of tasks.values()){
    if(uploads>=2)break;
    if(!job.source||job.started||job.abort.signal.aborted)continue;
    job.started=true;
    uploads++;
    runJob(job);
  }
}
go.onclick=()=>{
  if(!file)return;
  for(const id of controls)if($(id).getClientRects().length&&!$(id).reportValidity())return;
  const language=$('language').value;
  const options={size:file.size,uiLanguage:uiLanguage(),language:language==='ru'&&$('mixed').checked?'ru-de':language};
  for(const id of controls)options[id]=Number($(id).dataset.value);
  for(const k of ['cut','denoise','level'])options[k]=$(k).checked;
  const id=lastId=Math.max(Date.now(),lastId+1);
  enqueue({source:file,name:file.name,id,options,subscription:notificationSubscription()});
  reset();
};
async function runJob(job){
  const stage=job.stage;
  const stopped=()=>job.abort.signal.aborted;
  async function post(path,body='',offset){
    const headers={'X-Edit':'1','X-Job':job.token||''};
    if(path==='part')headers['X-Offset']=String(offset);
    const attempts=path==='begin'?1:4;
    for(let attempt=0;attempt<attempts;attempt++){
      const controller=new AbortController();
      const stop=()=>controller.abort();
      job.abort.signal.addEventListener('abort',stop,{once:true});
      const timer=setTimeout(stop,path==='status'||path==='begin'?12000:90000);
      try{
        if(job.abort.signal.aborted)throw new TypeError();
        const response=await fetch('/'+path,{method:'POST',body,redirect:'manual',
          signal:controller.signal,headers,cache:'no-store'});
        const type=response.headers.get('content-type')||'';
        if(path==='begin'&&response.status===429&&type.includes('application/json'))return {};
        if(!response.ok&&type.includes('application/json')){
          const problem=await response.json();
          // The server may have received the chunk just before the link dropped.
          if(path==='part'&&response.status===409&&problem.offset===offset+body.size)return problem;
          if(response.status===404)throw Error('Задание больше недоступно · Выберите ролик заново');
          if([400,409,413,507].includes(response.status))throw Error(problem.error||'Проверьте параметры монтажа');
        }
        if(response.status===413)throw Error('Сервер отклонил загрузку · Проверьте размер запроса');
        if(!response.ok||!type.includes(path==='result'?'application/octet-stream':'application/json'))throw new TypeError();
        return await (path==='result'?response.blob():response.json());
      }catch(e){
        if(job.abort.signal.aborted)throw e;
        if(!(e instanceof TypeError||e instanceof SyntaxError||e.name==='AbortError'))throw e;
        if(attempt===attempts-1)throw new TypeError('Offline');
      }finally{
        clearTimeout(timer);
        job.abort.signal.removeEventListener('abort',stop);
      }
      stage('Восстанавливаем связь');
      await new Promise(r=>setTimeout(r,1000*2**attempt));
    }
  }
  const chunk=4*1024*1024;
  try{
    if(job.source){
      try{
        const subscription=await job.subscription;
        if(subscription)job.options.subscription=subscription;
        while(!job.token){
          if(stopped())return;
          const data=await post('begin',JSON.stringify(job.options));
          if(data.token)job.token=data.token;
          else{stage('Ожидание загрузки');await delay(1500)}
        }
        if(stopped()){clearServer(job);return}
        const source=job.source;
        for(let i=job.offset||0;i<source.size;i+=chunk){
          stage('Загрузка '+Math.floor(i/source.size*100)+'%');
          if(i+chunk>=source.size)remember(job);
          const part=source.slice(i,i+chunk,'application/octet-stream');
          const ack=await post('part',part,i);
          if(ack.offset!==i+part.size)throw Error('Загрузка прервалась');
          job.offset=ack.offset;
        }
        job.source=null;
      }finally{
        uploads--;
        pump();
        updateQueue();
      }
    }
    let meta;
    while(!stopped()){
      const state=await post('status');
      if(state.uploading){stage('Ожидание завершения загрузки');await delay(2000);continue}
      if(state.stage.startsWith('!'))throw Error(state.stage.slice(1));
      stage(state.stage);
      if(state.meta){meta=state.meta;break}
      await delay(document.hidden?6000:1200);
    }
    if(stopped())return;
    const parts=[];
    for(let i=0;i<meta.size;i+=chunk){
      stage('Скачиваем монтаж · '+Math.floor(i/meta.size*100)+'%');
      const part=await post('result',String(i));
      if(part.size!==Math.min(chunk,meta.size-i))throw new TypeError();
      parts.push(part);
    }
    if(stopped())return;
    job.cancel.disabled=true;
    const archive=new Blob(parts,{type:'application/zip'});
    try{
      await storeResult('put',job.id,{archive,meta,token:meta.temporary?null:job.token});
    }catch{
      job.failed=true;
      job.stage('Нет места в браузере');
      label(job.retry,'Открыть');
      job.retry.hidden=false;
      job.retry.onclick=()=>{
        if(file&&!confirm(t('Открыть монтаж и сбросить выбранное видео?')))return;
        reset();finish(archive,meta);
      };
      job.cancel.disabled=false;
      return;
    }
    if(meta.temporary)clearServer(job);
    try{if(job.name)localStorage.setItem('skleyka.name.'+job.id,job.name)}catch{}
    removeTask(job);
    await library();
  }catch(err){
    if(stopped())return;
    job.failed=true;
    if(err instanceof TypeError&&(job.token||job.source)){
      job.retryable=true;
      stage('Связь прервалась');
      job.retry.hidden=false;
    }else{
      job.source=null;
      forget(job);
      clearServer(job);
      stage(err instanceof TypeError?'Не удалось загрузить видео':err.message);
      job.finished=true;
      label(job.cancel,'Убрать');
    }
    updateQueue();
  }
}

const controls=['speed','pause','keep','strength','gain'];
const fmt=n=>n.toFixed(2).replace('.',decimal());
for(const id of controls){
  const input=$(id),slider=$(id+'Range');
  const restore=input.closest('.control').querySelector('.restore');
  const display=()=>{
    input.dataset.value=slider.value;
    input.value=slider.value.replace('.',decimal());
    input.setCustomValidity('');
    restore.disabled=slider.value===slider.defaultValue;
  };
  const parse=()=>{
    const raw=input.value.trim().replace(',','.');
    const value=Number(raw);
    const format=slider.step==='1'?/^\d+$/:/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/;
    const valid=format.test(raw)&&value>=+slider.min&&value<=+slider.max;
    const bounds=[slider.min,slider.max].map(n=>n.replace('.',decimal())).join(english?' to ':' до ');
    input.setCustomValidity(valid?'':english?'Enter '+(slider.step==='1'?'an integer':'a number with up to two decimals')+' from '+bounds:'Введите '+(slider.step==='1'?'целое число':'число с точностью до сотых')+' от '+bounds);
    // The range snaps to its step, but typed values retain hundredths.
    if(valid)slider.value=input.dataset.value=String(value);
    restore.disabled=valid&&value===Number(slider.defaultValue);
    return valid;
  };
  restore.onclick=()=>{
    slider.value=slider.defaultValue;
    display();
    saveSettings();
  };
  slider.oninput=display;
  input.oninput=parse;
  input.onblur=()=>{if(parse())input.value=input.dataset.value.replace('.',decimal())};
  input.onkeydown=event=>{
    if(event.key==='Enter'){
      event.preventDefault();
      if(parse())input.blur();else input.reportValidity();
    }
  };
}
const form=$('settings'),advanced=form.querySelector('details');
const preferencesKey='skleyka.settings.v1';
const fields=[...form.querySelectorAll('input[type=text],input[type=checkbox],select')];
function changes(){
  const values={};
  for(const field of fields){
    const toggle=field.type==='checkbox',numeric=field.type==='text';
    const value=toggle?field.checked:numeric?field.dataset.value:field.value;
    const initial=toggle?field.defaultChecked:numeric?$(field.id+'Range').defaultValue:field.options[0].value;
    if(value!==initial)values[field.id]=value;
  }
  return values;
}
function saveSettings(){
  const values=changes();
  $('defaults').hidden=!Object.keys(values).length;
  try{
    if($('defaults').hidden)localStorage.removeItem(preferencesKey);
    else localStorage.setItem(preferencesKey,JSON.stringify(values));
  }catch{
    try{sessionStorage.setItem(preferencesKey,JSON.stringify(values))}catch{return false}
  }
  return true;
}
function applySettings(values){
  form.reset();
  for(const id of controls)$(id+'Range').oninput();
  for(const field of fields){
    const value=values?.[field.id];
    if(field.type==='checkbox'){
      if(typeof value==='boolean')field.checked=value;
    }else if(field.type==='text'&&typeof value==='string'){
      field.value=value.replace('.',decimal());
      if(!field.oninput())$(field.id+'Range').oninput();
    }else if(field.tagName==='SELECT'&&[...field.options].some(o=>o.value===value)){
      field.value=value;
    }
  }
  $('language').onchange();
  $('tuning').hidden=!$('cut').checked;
  $('sound').hidden=!$('denoise').checked;
  $('levelSettings').hidden=!$('level').checked;
  advanced.open=false;
  saveSettings();
}
form.onsubmit=event=>event.preventDefault();
form.addEventListener('input',saveSettings);
form.addEventListener('change',saveSettings);
$('defaults').onclick=()=>applySettings({});

if('scrollRestoration' in history)history.scrollRestoration='manual';
reset();
let preferences;
try{preferences=JSON.parse(localStorage.getItem(preferencesKey))}catch{}
try{
  preferences??=JSON.parse(sessionStorage.getItem(preferencesKey)||sessionStorage.getItem('skleyka.updateSettings'));
  sessionStorage.removeItem('skleyka.updateSettings');
  sessionStorage.removeItem(preferencesKey);
}catch{}
applySettings(preferences);
function refreshLibrary(){
  library().catch(()=>{label($('error'),'Локальное хранилище недоступно');});
}
refreshLibrary();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshLibrary()});
window.addEventListener('pageshow',event=>{if(event.persisted)refreshLibrary()});
try{
  const records=Object.keys(localStorage).filter(k=>k.startsWith(prefix)||k===pendingKey);
  for(const key of records){
    const job=JSON.parse(localStorage.getItem(key));
    if(job?.token&&job.id&&!tasks.has(job.id))enqueue({...job,persisted:true});
  }
}catch{}
function resumePending(){
  if(navigator.onLine&&!document.hidden)for(const job of tasks.values()){
    if(job.retryable&&!job.retry.hidden)job.retry.click();
  }
}
window.addEventListener('online',resumePending);
document.addEventListener('visibilitychange',resumePending);

function makeChart(meta){
  let total=0;
  const starts=meta.lengths.map(len=>{const start=total;total+=len;return start});
  chart={...meta,starts,total,index:0};
  $('wave').setAttribute('aria-valuemax',total.toFixed(3));
  draw();
}
function draw(){
  if(!chart)return;
  const {peaks,starts,total,spans,lengths,original}=chart;
  const cv=$('wave'),ctx=cv.getContext('2d'),w=cv.width,h=cv.height;
  const t=Math.min(total,player.currentTime||0);
  let i=0;
  while(i+1<starts.length&&starts[i+1]<=t+.0001)i++;
  chart.index=i;
  // Project edited audio onto the source timeline, leaving deleted spans grey.
  const scale=w/original;
  ctx.fillStyle='#dadce5';ctx.fillRect(0,0,w,h);
  spans.forEach(([a,b],n)=>{
    const x=a*scale,width=(b-a)*scale;
    ctx.fillStyle=n===i?'#e3ddff':'#f1efff';
    ctx.fillRect(x,0,width,h);
    const bars=Math.max(1,Math.round(width/7));
    const step=width/bars;
    for(let j=0;j<bars;j++){
      const begin=starts[n]+lengths[n]*j/bars;
      const end=starts[n]+lengths[n]*(j+1)/bars;
      const first=Math.floor(begin/total*peaks.length);
      const last=Math.ceil(end/total*peaks.length);
      const height=Math.max(5,...peaks.slice(first,last).map(p=>p*1.32));
      ctx.fillStyle=begin<t?'#472cc2':'#8069ed';
      ctx.fillRect(x+j*step,(h-height)/2,step*.68,height);
    }
  });
  const [a,b]=spans[i];
  const sourceTime=a+(b-a)*(t-starts[i])/lengths[i];
  ctx.fillStyle='#24174d';
  ctx.fillRect(Math.max(0,Math.min(w-4,sourceTime*scale-2)),0,4,h);
  cv.setAttribute('aria-valuenow',t.toFixed(3));
  $('prev').disabled=i===0;$('next').disabled=i===starts.length-1;
}
function seek(t){
  if(!chart)return;
  player.currentTime=Math.max(0,Math.min(chart.total-.001,t));draw();
}
$('prev').onclick=()=>seek(chart.starts[chart.index-1]);
$('next').onclick=()=>seek(chart.starts[chart.index+1]);
$('wave').onclick=ev=>{
  const box=ev.currentTarget.getBoundingClientRect();
  if(!chart)return;
  const x=(ev.clientX-box.left)/box.width*chart.original;
  for(const [i,[a,b]] of chart.spans.entries()){
    if(x<a)return seek(chart.starts[i]);
    if(x<b)return seek(chart.starts[i]+(x-a)/(b-a)*chart.lengths[i]);
  }
  seek(chart.total);
};
$('wave').onkeydown=ev=>{
  if(['ArrowLeft','ArrowRight'].includes(ev.key)){
    ev.preventDefault();seek(player.currentTime+(ev.key==='ArrowLeft'?-.1:.1));
  }
};
player.ontimeupdate=player.onseeked=draw;
player.addEventListener("loadedmetadata",draw);

if(new URLSearchParams(location.search).has('fresh'))history.replaceState(null,'','/');
const refreshApp=$('refreshApp');

refreshApp.onclick=async()=>{
  if(file&&!confirm(t('Сбросить выбранное видео?')))return;
  reset();
  if(refreshApp.disabled||tasks.size||!navigator.onLine)return;
  refreshApp.disabled=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  const url='/?fresh='+Date.now();
  let navigate=false;
  try{
    const res=await fetch(url,{cache:'no-store',redirect:'manual',signal:controller.signal});
    const latest=res.ok?(await res.text()).match(/data-build="([a-f0-9]{20})"/)?.[1]:null;
    if(tasks.size||chart||file||latest===document.documentElement.dataset.build)return;
    const login=res.type==='opaqueredirect'||[401,403].includes(res.status)||(res.ok&&!latest);
    if(!latest&&(!login||!confirm(t('Возможно, нужен повторный вход · Открыть стенд?'))))return;
    saveSettings();
    // Top-level navigation can follow the host's sign-in redirect.
    location.replace(url);
    navigate=true;
  }catch{
    alert(t(!navigator.onLine?'Нет подключения к сети':controller.signal.aborted?
      'Стенд не ответил за 15 секунд':'Не удалось связаться со стендом'));
  }finally{
    clearTimeout(timeout);
    if(!navigate)refreshApp.disabled=false;
  }
};

if ('serviceWorker' in navigator && window.isSecureContext) {
  const build=document.documentElement.dataset.build;
  const sw=navigator.serviceWorker;
  const settings=$('settings');
  let registration,checking=false,waiting=false,reloading=false;
  function applyUpdate(){
    if(!waiting||reloading||document.hidden||!navigator.onLine||tasks.size||
       chart||file||$('error').textContent||settings.querySelector('input[type=text]:focus,select:focus,input[type=range]:active'))return;
    if(refreshApp.disabled||!saveSettings())return;
    reloading=true;
    location.reload();
  }
  const askVersion=()=>sw.controller?.postMessage('GET_BUILD');
  sw.addEventListener('message',event=>{
    if(event.source!==sw.controller||event.data?.type!=='BUILD')return;
    waiting=event.data.build!==build;
    applyUpdate();
  });
  sw.addEventListener('controllerchange',askVersion);
  settings.addEventListener('focusout',()=>queueMicrotask(applyUpdate));
  $('clear').addEventListener('click',applyUpdate);
  async function check(){
    if(checking||document.hidden||!navigator.onLine)return;
    checking=true;
    try{
      if(!registration)registration=await sw.register('/sw.js',{updateViaCache:'none'});
      else await registration.update();
      if(!registration.installing&&!registration.waiting)askVersion();
    }catch{
      // Retry when the app returns to the foreground or reconnects.
    }finally{checking=false}
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('focus',check);
  check();
}

async function notificationSubscription(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))return;
  try{
    const permission=Notification.permission==='default'
      ?await Notification.requestPermission():Notification.permission;
    if(permission!=='granted')return;
    const subscribe=async()=>{
      const {key}=await (await fetch('/push-key',{cache:'no-store'})).json();
      const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      const manager=(await navigator.serviceWorker.ready).pushManager;
      const saved=await manager.getSubscription();
      if(saved){
        const oldKey=new Uint8Array(saved.options.applicationServerKey);
        if(bytes.every((v,i)=>oldKey[i]===v))return saved.toJSON();
        await saved.unsubscribe();
      }
      return (await manager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})).toJSON();
    };
    return await Promise.race([subscribe(),new Promise(resolve=>setTimeout(resolve,4000))]);
  }catch{ /* Continue editing when push is unavailable */ }
}

$('uiLang').onclick=()=>{
  english=!english;
  try{localStorage.setItem(localeKey,uiLanguage())}catch{}
  renderLanguage();
  syncLocale();
  for(const id of controls){
    const input=$(id);
    input.value=input.value.replace(/[.,]/,decimal());
    input.oninput();
  }
  player.setAttribute('aria-label',t($('result').hidden?'Исходник':'Монтаж'));
  for(const track of player.querySelectorAll('track'))track.label=t('Субтитры');
  renderStats?.();
  refreshLibrary();
  refreshExportLanguage();
};
