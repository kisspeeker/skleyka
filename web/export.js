'use strict';
// Keep filename, file modification time and MP4 creation time in the same order.
// Only patch the share copy. FFmpeg +faststart puts moov before media data.
async function datedClip(file,lastModified){
  const head=new DataView(await file.slice(0,4096).arrayBuffer());
  const seconds=lastModified/1000+2082844800; // MP4 epoch is 1904
  function boxType(view,p){
    return String.fromCharCode(...new Uint8Array(view.buffer,p+4,4));
  }
  function stamp(head,start,end){
    for(let p=start;p+8<=end;){
      const size=head.getUint32(p),type=boxType(head,p);
      if(size<8 || p+size>end)return;
      if(['moov','trak','mdia'].includes(type)){
        stamp(head,p+8,p+size);
      }else if(['mvhd','tkhd','mdhd'].includes(type) && size>=20){
        const version=head.getUint8(p+8);
        if(version===0 && seconds<=0xffffffff){
          head.setUint32(p+12,seconds);
          head.setUint32(p+16,seconds);
        }else if(version===1 && size>=28){
          head.setBigUint64(p+12,BigInt(seconds));
          head.setBigUint64(p+20,BigInt(seconds));
        }
      }
      p+=size;
    }
  }
  for(let p=0;p+8<=head.byteLength;){
    const size=head.getUint32(p);
    if(size<8 || p+size>file.size)break;
    if(boxType(head,p)==='moov' && p+size<=4*1024*1024){
      const buffer=await file.slice(0,p+size).arrayBuffer();
      const header=new DataView(buffer);
      stamp(header,p+8,p+size);
      return new File([buffer,file.slice(p+size)],file.name,{type:file.type,lastModified});
    }
    p+=size;
  }
  return new File([file],file.name,{type:file.type,lastModified});
}

// process_video.py writes uncompressed ZIP entries with known sizes.
// Read only local headers, including ZIP64 sizes, even for older saved edits.
async function clipFiles(archive,count,signal){
  const files=[];
  const decoder=new TextDecoder();
  let offset=0;
  while(offset<archive.size && files.length<count){
    if(signal.aborted)return [];
    const bytes=new Uint8Array(await archive.slice(offset,offset+128).arrayBuffer());
    const header=new DataView(bytes.buffer);
    if(header.getUint32(0,true)!==0x04034b50 || header.getUint16(6,true)&9 ||
       header.getUint16(8,true)!==0)throw Error('Invalid ZIP entry');
    const end=30+header.getUint16(26,true);
    const start=offset+end+header.getUint16(28,true);
    let size=header.getUint32(18,true);
    if(size===0xffffffff){
      if(header.getUint16(end,true)!==1)throw Error('Missing ZIP64 size');
      size=Number(header.getBigUint64(end+4,true));
    }
    offset=start+size;
    if(!Number.isSafeInteger(offset) || offset>archive.size)throw Error('Invalid ZIP size');
    const name=decoder.decode(bytes.subarray(30,end));
    if(/^clips\/\d+\.mp4$/.test(name)){
      files.push(new File([archive.slice(start,offset)],name.slice(6),{type:'video/mp4'}));
    }
  }
  if(files.length!==count)throw Error('Missing clips');
  files.sort((a,b)=>parseInt(a.name,10)-parseInt(b.name,10));
  const now=Math.floor(Date.now()/1000)*1000;
  for(let i=0;i<count;i++){
    if(signal.aborted)return [];
    if(parseInt(files[i].name,10)!==i+1)throw Error('Invalid clip sequence');
    files[i]=await datedClip(files[i],now-(count-1-i)*2000);
  }
  return files;
}

let exportAbort;
function clearCapcut(){
  exportAbort?.abort();
  $('shareClips').hidden=true;
  $('shareClips').onclick=null;
  const button=$('capcut');
  button.disabled=false;
  button.onclick=null;
  $('capcutNote').hidden=true;
  $('capcutNote').textContent='';
  delete $('capcutNote').dataset.label;
  delete $('capcutNote').dataset.laptop;
  delete $('shareClips').dataset.count;
}
function refreshExportLanguage(){
  const clips=$('shareClips'),note=$('capcutNote');
  if(clips.dataset.count)clips.textContent=t('Скачать клипы')+' ('+clips.dataset.count+')';
  const login=note.querySelector('a');
  if(login){
    note.firstChild.data=t('После входа вернитесь сюда · ');
    login.textContent=t('Войти в CapCut');
  }else if(note.dataset.laptop&&!note.dataset.label){
    note.textContent=t('Для входа откройте на ноутбуке со Склейкой личную ссылку на 10 минут — ')+note.dataset.laptop;
  }
}
function prepareCapcut(archive,meta){
  const button=$('capcut'),note=$('capcutNote');
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  if(ios){
    button.hidden=true;
    exportAbort=new AbortController();
    const {signal}=exportAbort;
    const clips=$('shareClips');
    function warn(message){
      label(note,message);
      note.hidden=false;
    }
    function fallback(){
      clips.hidden=true;
      warn('Клипы доступны в архиве ZIP');
    }
    if(!navigator.share || !navigator.canShare)return fallback();
    clips.hidden=false;
    clips.disabled=true;
    clips.dataset.count=meta.count;
    refreshExportLanguage();
    clipFiles(archive,meta.count,signal).then(files=>{
      if(signal.aborted)return;
      const batch={files};
      if(!navigator.canShare(batch))return fallback();
      clips.onclick=async()=>{
        note.hidden=true;
        try{
          await navigator.share(batch);
        }catch(error){
          if(error.name!=='AbortError' && !signal.aborted)warn('Не удалось передать клипы вместе');
        }
      };
      clips.disabled=false;
    }).catch(()=>{
      if(!signal.aborted)fallback();
    });
    return;
  }
  button.hidden=false;
  button.textContent=t('Открыть в CapCut');
  button.onclick=async()=>{
    if(!confirm(t('Отправить смонтированное видео и субтитры в CapCut? Видео будет доступно всем, у кого есть ссылка на него')))return;
    const popup=window.open('about:blank','_blank');
    if(popup)popup.opener=null;
    button.disabled=true;
    note.hidden=false;
    label(note,'Подключаем CapCut…');
    exportAbort=new AbortController();
    const {signal}=exportAbort;
    let key='',sent=false;
    async function api(action,body='',offset=0){
      const response=await fetch('/capcut/'+action,{method:'POST',body,signal,redirect:'error',
        headers:{'X-UI-Language':uiLanguage(),'X-Edit':'1','X-Job':key,'X-Offset':String(offset)}});
      const data=await response.json();
      if(data.error||!response.ok)throw Error(data.error||'Ошибка CapCut');
      return data;
    }
    const wait=()=>new Promise(resolve=>setTimeout(resolve,2000));
    try{
      const draft=await cloudDraft(archive,meta);
      const login=await api('start');
      key=login.key;
      if(login.laptop){
        popup?.close();
        delete note.dataset.label;
        note.dataset.laptop=login.laptop;
        note.textContent=t('Для входа откройте на ноутбуке со Склейкой личную ссылку на 10 минут — ')+login.laptop;
      }else{
        delete note.dataset.label;
        note.textContent=t('После входа вернитесь сюда · ');
        const a=document.createElement('a');
        a.href=login.auth;a.rel='noopener noreferrer';a.target='_blank';a.textContent=t('Войти в CapCut');
        note.append(a);
        if(popup)popup.location.replace(login.auth);
      }
      for(;;){
        const state=await api('status');
        if(state.ready)break;
        if(state.pair){
          if(document.hidden){await wait();continue}
          const pin=prompt(t('Введите код со страницы входа на ноутбуке'));
          if(!pin)throw Error('Вход отменён');
          await api('pair',pin);
        }else await wait();
      }
      const video=archive.slice(...meta.files['preview.mp4']);
      const chunk=4*1024**2;
      for(let i=0;i<video.size;i+=chunk){
        label(note,'Подготовка видео · '+Math.floor(i/video.size*100)+'%');
        await api('part',video.slice(i,i+chunk),i);
      }
      sent=true;
      await api('save',draft);
      for(;;){
        const state=await api('status');
        if(state.url){
          label(note,'Проект сохранён в CapCut Web');
          button.onclick=()=>window.open(state.url,'_blank','noopener,noreferrer');
          return;
        }
        label(note,state.status);
        await wait();
      }
    }catch(e){
      if(!signal.aborted)label(note,(sent?'Проверьте проекты в CapCut перед повтором · ':'')+e.message);
      try{if(popup?.location.href==='about:blank')popup.close()}catch{}
    }finally{if(!signal.aborted)button.disabled=false}
  };
}
