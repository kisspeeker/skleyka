const $=id=>document.getElementById(id);
const build=document.documentElement.dataset.build;
const tools=()=>import('/decor-vendor.js?v='+build);
let loaded;
async function loadFonts(){
  const {fonts}=await tools();
  await Promise.all(Object.entries(fonts).flatMap(([name,files])=>files.map(async(data,index)=>{
    const bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));
    const face=new FontFace(name,bytes,{unicodeRange:index?'U+0400-052F':'U+0000-03FF,U+2000-206F'});
    document.fonts.add(await face.load());
  })));
}
export function parseSrt(text){
  const stamp=s=>s.split(/[:,.]/).map(Number).reduce((v,n,i)=>v*(i===3?1000:60)+n,0)/1000;
  let end=0;
  return text.trim().split(/\r?\n\s*\r?\n/).map(block=>{
    const lines=block.split(/\r?\n/);
    if(/^\d+$/.test(lines[0]))lines.shift();
    const times=lines.shift()?.match(/^(\d+:\d\d:\d\d[,.]\d{3})\s+-->\s+(\d+:\d\d:\d\d[,.]\d{3})/);
    if(!times||!lines.length)throw Error('Проверьте формат SRT');
    const a=stamp(times[1]),b=stamp(times[2]);
    if(a<end||a>=b)throw Error('Проверьте тайминги SRT');
    end=b;
    return {a,b,lines:lines.slice(0,1).concat(lines.length>1?[lines.slice(1).join(' ')]:[])};
  });
}
function paint(ctx,time,cues,style){
  let lo=0,hi=cues.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(cues[mid].b<=time)lo=mid+1;else hi=mid}
  const cue=cues[lo];
  if(!cue||time<cue.a)return;
  const {width:w,height:h}=ctx.canvas;
  let size=style.size*h/100;
  ctx.font=size+'px "'+style.font+'"';
  const measure=()=>cue.lines.map(line=>ctx.measureText(line).width);
  size*=Math.min(1,w*.93/(Math.max(...measure())+size*.9));
  ctx.font=size+'px "'+style.font+'"';
  const widths=measure(),lineH=size*1.34,total=lineH*widths.length;
  const y=Math.max(total/2,Math.min(h-total/2,h*style.y/100))-total/2;
  function box(width,top,height){
    ctx.fillStyle='white';ctx.beginPath();
    ctx.roundRect((w-width)/2-size*.45,top,width+size*.9,height,size*.24);ctx.fill();
  }
  if(style.box==='block')box(Math.max(...widths),y,total);
  ctx.textAlign='center';ctx.textBaseline='middle';
  cue.lines.forEach((line,i)=>{
    const top=y+i*lineH;
    if(style.box==='lines')box(widths[i],top+size*.04,lineH-size*.08);
    ctx.fillStyle='#16161b';ctx.fillText(line,w/2,top+lineH*.52);
  });
}

// Only the video track is re-encoded. MP4-compatible audio is passed through.
async function render(mp4,cues,style,signal,progress){
  const m=await tools();
  const input=new m.Input({source:new m.BlobSource(mp4),formats:[m.MP4]});
  const output=new m.Output({format:new m.Mp4OutputFormat(),target:new m.BufferTarget()});
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  try{
    const conversion=await m.Conversion.init({input,output,video:{codec:'avc',bitrate:m.QUALITY_HIGH,
      process(sample){
        if(canvas.width!==sample.displayWidth||canvas.height!==sample.displayHeight){
          canvas.width=sample.displayWidth;canvas.height=sample.displayHeight;
        }
        sample.draw(ctx,0,0,canvas.width,canvas.height);
        paint(ctx,sample.timestamp,cues,style);
        return canvas;
      }}});
    if(!conversion.isValid||conversion.discardedTracks.length)throw Error('Браузер не поддерживает экспорт этого видео');
    conversion.onProgress=p=>progress(Math.floor(p*100));
    signal.throwIfAborted();
    const cancel=()=>conversion.cancel();
    signal.addEventListener('abort',cancel);
    try{await conversion.execute()}finally{signal.removeEventListener('abort',cancel)}
    return new Blob([output.target.buffer],{type:'video/mp4'});
  }finally{input.dispose()}
}
async function pack(archive,video,project,signal){
  const {ZipReader,ZipWriter,BlobReader,BlobWriter}=await tools();
  const options={level:0,useWebWorkers:false,signal};
  const reader=new ZipReader(new BlobReader(archive),options);
  const writer=new ZipWriter(new BlobWriter('application/zip'),options);
  const add=(name,blob)=>writer.add(name,new BlobReader(blob),options);
  try{
    for(const entry of await reader.getEntries()){
      if(['preview.mp4','captions.srt','style.json'].includes(entry.filename))continue;
      await add(entry.filename,await entry.getData(new BlobWriter(),options));
    }
    await add('preview.mp4',video);
    await add('captions.srt',new Blob([project.srt]));
    await add('style.json',new Blob([JSON.stringify(project.style)]));
    return await writer.close();
  }finally{await reader.close()}
}
export function mount({archive,meta,id,player,prepare,signal}){
  const mode=$('design'),panel=$('styling'),note=$('designNote'),canvas=$('overlay');
  const ctx=canvas.getContext('2d'),zip=$('zip'),apply=$('bake');
  const base=zip.href,storage=id?'skleyka.design.'+id:null;
  const span=meta.files['captions.srt'];
  const original=span?archive.slice(...span).text():Promise.resolve('');
  const msg=text=>{note.textContent=text};
  const style=()=>({font:$('typeface').value,box:$('box').value,size:+$('typeSize').value,y:+$('position').value});
  let output,analysis,encoding,cues=[],ready=false,revision=0;
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal});
  function preview(){
    if(!player.videoWidth||canvas.hidden)return;
    const w=player.videoWidth,h=player.videoHeight;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.clearRect(0,0,w,h);
    paint(ctx,player.currentTime,cues,style());
  }
  function refresh(){
    const active=mode.value!=='off';
    canvas.hidden=!active;
    for(const track of player.textTracks)track.mode=active?'hidden':'showing';
    $('typeSizeLabel').textContent=$('typeSize').value+'%';
    $('positionLabel').textContent=$('position').value+'%';
    if(output){URL.revokeObjectURL(output);output=null;prepare(archive,meta)}
    zip.href=base;
    $('downloads').hidden=active;
    apply.hidden=!active;
    $('previewTitles').disabled=!cues.length;
    apply.disabled=!ready||!cues.length||!!analysis;
    preview();
  }
  function update(){
    revision++;
    let error='';
    try{cues=parseSrt($('srtText').value)}catch(e){cues=[];error=e.message}
    msg(error);
    refresh();
    if(storage)try{
      localStorage.setItem(storage,JSON.stringify({mode:mode.value,style:style(),srt:$('srtText').value}));
    }catch{msg('Настройки не сохранились на устройстве')}
  }
  function setStyle(s){
    $('typeface').value=s.font;$('box').value=s.box;
    $('typeSize').value=s.size;$('position').value=s.y;
  }
  function preset(box,y,size){
    setStyle({box,y,size,font:box==='lines'?'playfair-display':'rubik'});
    $('preset').value=box;
  }
  function show(){
    analysis?.abort();analysis=null;
    panel.hidden=mode.value==='off';
    $('referenceRow').hidden=mode.value!=='reference';
    $('presetRow').hidden=mode.value!=='template';
    if(!panel.hidden){
      (loaded??=loadFonts()).then(()=>{
        if(signal.aborted)return;
        ready=true;apply.disabled=!cues.length||!!analysis;preview();
      }).catch(()=>{loaded=null;if(!signal.aborted)msg('Не удалось загрузить шрифты')});
    }
    update();
    if(panel.hidden)msg('');
  }
  const observer=new MutationObserver(()=>{if(!canvas.hidden)for(const t of player.textTracks)t.mode='hidden'});
  observer.observe(player,{childList:true});
  signal.addEventListener('abort',()=>{
    observer.disconnect();analysis?.abort();encoding?.abort();
    if(output)URL.revokeObjectURL(output);
    apply.textContent='Применить оформление';
    canvas.hidden=true;panel.hidden=true;mode.value='off';mode.disabled=false;
    panel.disabled=false;$('downloads').hidden=false;apply.hidden=true;
    $('reference').value='';$('srtFile').value='';$('srtText').value='';msg('');
  },{once:true});
  for(const event of ['timeupdate','seeked','loadedmetadata','play'])listen(player,event,preview);
  let frame;
  function follow(){
    if(signal.aborted||player.paused||canvas.hidden)return;
    preview();
    frame=player.requestVideoFrameCallback(follow);
  }
  function sync(){
    if(!player.requestVideoFrameCallback)return;
    if(frame!=null)player.cancelVideoFrameCallback(frame);
    follow();
  }
  listen(player,'playing',sync);
  listen(mode,'change',()=>{show();sync()});
  signal.addEventListener('abort',()=>{if(frame!=null)player.cancelVideoFrameCallback(frame)},{once:true});
  listen($('previewTitles'),'click',()=>{
    if(!cues.length)return;
    player.pause();
    const cue=cues.find(c=>c.b>player.currentTime)||cues[0];
    player.currentTime=(cue.a+cue.b)/2;
    player.scrollIntoView({block:'nearest'});
  });
  listen($('preset'),'change',()=>{
    if($('preset').value==='lines')preset('lines',72,4);
    else preset('block',80,4);
    update();
  });
  for(const key of ['typeface','box','typeSize','position','srtText'])listen($(key),'input',update);
  listen($('srtFile'),'change',async()=>{
    const file=$('srtFile').files[0];if(!file)return;
    const text=await file.text();if(signal.aborted)return;
    try{parseSrt(text);$('srtText').value=text;update()}catch(e){msg(e.message)}
  });
  listen($('reference'),'change',async()=>{
    const file=$('reference').files[0];if(!file)return;
    analysis?.abort();
    const task=analysis=new AbortController(),start=revision;
    apply.disabled=true;
    try{
      const {analyze}=await import('/analyze.js?v='+build);
      if(task.signal.aborted)return;
      const hit=await analyze(file,task.signal,n=>msg('Анализ · '+n+' из 20'));
      if(task.signal.aborted||start!==revision)return;
      if(!hit){msg('Устойчивый стиль не найден · Настройки сохранены');return}
      preset(hit.box,hit.y,hit.size);update();msg('Совпадений · '+hit.matches+' из 20');
    }catch(e){if(!task.signal.aborted)msg(e.message)}
    finally{if(task===analysis){analysis=null;apply.disabled=!ready||!cues.length}}
  });
  listen(apply,'click',async()=>{
    if(encoding){encoding.abort();return}
    const task=encoding=new AbortController();
    const project={style:style(),srt:$('srtText').value};
    panel.disabled=mode.disabled=true;apply.textContent='Отменить';player.pause();
    msg('Подготовка видео · Оставьте вкладку открытой');
    try{
      const video=await render(archive.slice(...meta.files['preview.mp4'],'video/mp4'),cues,project.style,task.signal,
        n=>{if(!task.signal.aborted)msg('Оформление · '+n+'% · Оставьте вкладку открытой')});
      task.signal.throwIfAborted();msg('Сборка ZIP');
      const blob=await pack(archive,video,project,task.signal);
      task.signal.throwIfAborted();
      zip.href=output=URL.createObjectURL(blob);
      prepare(video,{...meta,files:{'preview.mp4':[0,video.size]}});
      $('downloads').hidden=false;apply.hidden=true;msg('Оформление готово');
    }catch(e){
      if(!signal.aborted)msg(task.signal.aborted?'Отменено':'Не удалось оформить видео · Проверьте поддержку H.264 и свободную память');
      if(!task.signal.aborted)console.error(e);
    }finally{
      encoding=null;
      if(!signal.aborted){panel.disabled=mode.disabled=false;apply.textContent='Применить оформление'}
    }
  });
  mode.disabled=true;
  original.then(text=>{
    if(signal.aborted)return;
    preset('block',80,4);mode.value='off';$('srtText').value=text;
    $('srtEditor').open=!text;
    try{
      const saved=storage&&JSON.parse(localStorage.getItem(storage));
      if(saved){mode.value=saved.mode;setStyle(saved.style);$('preset').value=saved.style.box;$('srtText').value=saved.srt}
    }catch{}
    mode.disabled=false;
    if(mode.value!=='off')show();
  });
}
