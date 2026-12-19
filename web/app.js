'use strict';
const $=id=>document.getElementById(id);
const player=$('player'),pick=$('pick'),drop=$('drop'),go=$('go');
let original,chart,file,active,links=[];
const link=blob=>{const url=URL.createObjectURL(blob);links.push(url);return url};
function free(){
  chart=null;
  player.querySelectorAll('track').forEach(t=>t.remove());
  $('wave').getContext('2d').clearRect(0,0,$('wave').width,$('wave').height);
  $('stats').textContent='';
  player.pause();player.removeAttribute("src");player.load();
  for(const id of ['zip','mp4','sub']) $(id).removeAttribute('href');
  links.forEach(url=>URL.revokeObjectURL(url));links=[];
  file=null;pick.value='';$('name').textContent='';
}
function mode(state){
  $('fileRow').hidden=state==='done';
  $('timeline').hidden=state!=='done';
  $('editor').hidden=state==='busy';
  $('progress').hidden=state!=='busy';
  drop.hidden=state!=='empty';
  $('chosen').hidden=state==='empty';
  $('options').disabled=state==='busy';$('options').hidden=state==='done';
  $('result').hidden=state!=='done';$('replace').hidden=state==='done';
  go.disabled=state!=='chosen';
  player.setAttribute('aria-label',state==='done'?'Монтаж':'Исходник');
}
function clearServer(job){
  if(!job?.token)return Promise.resolve();
  return fetch('/clear',{method:'POST',headers:{'X-Edit':'1','X-Job':job.token},body:'',keepalive:true}).catch(()=>{});
}
function reset(message=''){
  const job=active;active=null;
  if(job){job.abort.abort();clearServer(job)}
  original=null;free();mode('empty');$('error').textContent=message;
}
function choose(f){
  if(!f||active)return;
  reset();
  if(!/\.(mov|mp4)$/i.test(f.name)||!f.size||f.size>200*1024**2){
    $('error').textContent='Поддерживаются MP4 и MOV до 200 МБ.';return;
  }
  file=original=f;player.src=link(f);$('name').textContent=f.name;mode('chosen');
}
drop.onclick=$('replace').onclick=()=>pick.click();
pick.onchange=()=>choose(pick.files[0]);
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=e=>{e.preventDefault();drop.ondragleave();choose(e.dataTransfer.files[0])};
$('again').onclick=()=>{choose(original);window.scrollTo(0,0)};
$('cut').onchange=()=>{$('tuning').hidden=!$('cut').checked};
$('denoise').onchange=()=>{$('sound').hidden=!$('denoise').checked};
$('level').onchange=()=>{$('levelSettings').hidden=!$('level').checked};
$('cancel').onclick=$('clear').onclick=()=>{reset();window.scrollTo(0,0)};
window.addEventListener('pagehide',()=>reset());
function finish(archive,meta){
  free();mode('done');
  const slice=(name,type)=>archive.slice(...meta.files[name],type);
  $('zip').href=link(archive);
  player.src=$('mp4').href=link(slice('preview.mp4','video/mp4'));
  $('sub').hidden=!meta.files['captions.srt'];
  if(!$('sub').hidden)$('sub').href=link(slice('captions.srt','application/x-subrip'));
  if(!$('sub').hidden){
    const url=player.src;
    slice('captions.srt','text/plain').text().then(text=>{
      if(url!==player.src)return;
      const track=document.createElement('track');
      track.kind='subtitles';track.label='Субтитры';track.srclang='ru';
      const vtt='WEBVTT\n\n'+text.replace(/(\d\d:\d\d:\d\d),(\d{3})/g,'$1.$2');
      track.src=link(new Blob([vtt],{type:'text/vtt'}));
      player.append(track);track.track.mode='showing';
    });
  }
  makeChart(meta);
  $('chosen').scrollIntoView({block:'start'});
  // Count only removed source ranges, independently of playback speed.
  let cursor=0,removed=0,count=0;
  for(const [start,end] of [...meta.spans,[meta.original,meta.original]]){
    if(start-cursor>1e-6){removed+=start-cursor;count++}
    cursor=end;
  }
  const noun=count%100>=11&&count%100<=14?'участков':
    count%10===1?'участок':[2,3,4].includes(count%10)?'участка':'участков';
  $('stats').textContent=fmt(meta.original)+' → '+fmt(meta.duration)+' с · Клипов: '+meta.count+
    (count?'\nВырезано: '+count+' '+noun+' · '+fmt(removed)+' с':'');
  if(meta.noise)$('stats').textContent+=' · Звук очищен';
}
go.onclick=async()=>{
  if(!file||active)return;
  for(const id of controls)if(!$(id).reportValidity())return;
  if(player.duration>300){$('error').textContent='Максимальная длительность видео — 5 минут.';return}
  const job=active={abort:new AbortController()};
  const stage=message=>{
    const [label,engine='']=message.split('\t');
    $('stage').textContent=label;
    $('engine').textContent=engine;
    $('engine').hidden=!engine;
  };
  async function post(path,body=''){
    const response=await fetch('/'+path,{method:'POST',body,signal:job.abort.signal,
      headers:{'X-Edit':'1','X-Job':job.token||''},cache:'no-store'});
    if(!response.ok){
      const problem=await response.json().catch(()=>({}));
      throw Error(problem.error||'Не удалось обработать запрос.');
    }
    return path==='result'?response.blob():response.json();
  }
  const chunk=4*1024*1024;
  try{
    player.pause();mode('busy');stage('Подготовка');$('error').textContent='';
    $('progress').scrollIntoView({block:'center'});
    const options={size:file.size};
    for(const id of controls)options[id]=+$(id).value;
    for(const k of ['cut','denoise','level'])options[k]=$(k).checked;
    job.token=(await post('begin',JSON.stringify(options))).token;
    for(let i=0;i<file.size;i+=chunk){
      stage('Загрузка · '+Math.round(i/file.size*100)+'%');
      await post('part',file.slice(i,i+chunk,'application/octet-stream'));
    }
    free();stage('Проверяем видео');
    let meta;
    while(!meta){
      await new Promise(resolve=>setTimeout(resolve,850));
      if(active!==job)return;
      const state=await post('status');
      if(state.stage.startsWith('!'))throw Error(state.stage.slice(1));
      stage(state.stage);meta=state.meta;
    }
    const parts=[];
    for(let i=0;i<meta.size;i+=chunk){
      stage('Получаем результат · '+Math.round(i/meta.size*100)+'%');
      const part=await post('result',String(i));
      if(part.size!==Math.min(chunk,meta.size-i))throw Error('Передача прервалась.');
      parts.push(part);
    }
    job.token=null; // The server clears the job when reading the final block.
    if(job===active){active=null;finish(new Blob(parts,{type:'application/zip'}),meta)}
  }catch(err){
    if(active===job)reset(err instanceof TypeError?'Нет соединения с сервером.':err.message);
  }
};

const controls=['speed','pause','keep','strength','gain'];
const fmt=n=>n.toFixed(2).replace('.',',');
for(const id of controls){
  const input=$(id),slider=$(id+'Range');
  slider.oninput=()=>{input.value=slider.value};
  input.oninput=()=>{if(input.validity.valid&&input.value!==''){slider.value=input.value}};
  input.onchange=()=>{input.value=slider.value};
}
function cleanStart(){
  reset();
  $('settings').reset();
  $('tuning').hidden=!$('cut').checked;
  $('sound').hidden=!$('denoise').checked;
  $('levelSettings').hidden=!$('level').checked;
}
$('settings').onsubmit=event=>event.preventDefault();
window.addEventListener('pageshow',cleanStart);
if('scrollRestoration' in history)history.scrollRestoration='manual';
cleanStart();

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
player.ontimeupdate=player.onseeked=player.onloadedmetadata=draw;

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js', {updateViaCache:'none'})
    .catch(error=>console.warn('Склейка доступна в браузере',error));
}
