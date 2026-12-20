'use strict';
let exportAbort;
function clearCapcut(){
  exportAbort?.abort();
  const button=$('capcut');
  button.disabled=false;
  button.onclick=null;
  $('capcutNote').hidden=true;
  $('capcutNote').textContent='';
}
function prepareCapcut(archive,meta){
  const button=$('capcut'),note=$('capcutNote');
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  if(ios){
    const video=archive.slice(...meta.files['preview.mp4'],'video/mp4');
    const data={files:[new File([video],'montage.mp4',{type:video.type})]};
    function download(){
      const a=document.createElement('a');
      a.href=player.src;
      a.download='montage.mp4';
      a.target='_blank';
      a.rel='noopener';
      a.click();
    }
    button.textContent='Поделиться MP4';
    button.onclick=async function shareAction(){
      try{
        if(!navigator.share || !navigator.canShare?.(data))return download();
        // iOS requires a direct user gesture before opening the share sheet.
        await navigator.share(data);
      }catch(error){
        if(error.name==='AbortError' || button.onclick!==shareAction)return;
        note.hidden=false;
        note.textContent='Не удалось открыть меню iOS';
        button.textContent='Скачать MP4';
        button.onclick=download;
      }
    };
    return;
  }
  button.textContent='Открыть в CapCut';
  button.onclick=async()=>{
    if(!confirm('Отправить смонтированное видео и субтитры в CapCut? Видео будет доступно всем, у кого есть ссылка на него'))return;
    const popup=window.open('about:blank','_blank');
    if(popup)popup.opener=null;
    button.disabled=true;
    note.hidden=false;
    note.textContent='Подключаем CapCut…';
    exportAbort=new AbortController();
    const {signal}=exportAbort;
    let key='',sent=false;
    async function api(action,body='',offset=0){
      const response=await fetch('/capcut/'+action,{method:'POST',body,signal,redirect:'error',
        headers:{'X-Edit':'1','X-Job':key,'X-Offset':String(offset)}});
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
        note.textContent='Для входа откройте на ноутбуке со Склейкой личную ссылку на 10 минут — '+login.laptop;
      }else{
        note.textContent='После входа вернитесь сюда · ';
        const a=document.createElement('a');
        a.href=login.auth;a.rel='noopener noreferrer';a.target='_blank';a.textContent='Войти в CapCut';
        note.append(a);
        if(popup)popup.location.replace(login.auth);
      }
      for(;;){
        const state=await api('status');
        if(state.ready)break;
        if(state.pair){
          if(document.hidden){await wait();continue}
          const pin=prompt('Введите код со страницы входа на ноутбуке');
          if(!pin)throw Error('Вход отменён');
          await api('pair',pin);
        }else await wait();
      }
      const video=archive.slice(...meta.files['preview.mp4']);
      const chunk=4*1024**2;
      for(let i=0;i<video.size;i+=chunk){
        note.textContent='Подготовка видео · '+Math.floor(i/video.size*100)+'%';
        await api('part',video.slice(i,i+chunk),i);
      }
      sent=true;
      await api('save',draft);
      for(;;){
        const state=await api('status');
        if(state.url){
          note.textContent='Проект сохранён в CapCut Web';
          button.onclick=()=>window.open(state.url,'_blank','noopener,noreferrer');
          return;
        }
        note.textContent=state.status;
        await wait();
      }
    }catch(e){
      if(!signal.aborted)note.textContent=sent?'Проверьте проекты в CapCut перед повтором · '+e.message:e.message;
      try{if(popup?.location.href==='about:blank')popup.close()}catch{}
    }finally{if(!signal.aborted)button.disabled=false}
  };
}
