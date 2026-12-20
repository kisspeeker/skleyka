'use strict';
let exportGeneration=0;
function clearCapcut(){
  exportGeneration++;
  const project=$('capcut');
  project.hidden=true;
  project.removeAttribute('href');
  $('capcutNote').hidden=true;
  $('shareClips').hidden=true;
  $('shareClips').onclick=null;
  $('shareMessage').textContent='';
  player.onloadedmetadata=null;
}

function prepareSharing(archive,spans,generation){
  if(!spans?.length||!navigator.share||!navigator.canShare)return;
  const button=$('shareClips'),message=$('shareMessage');
  let index=0;
  function batch(){
    let files=spans.slice(index,index+10).map(([start,end],i)=>{
      const name=String(index+i+1).padStart(Math.max(3,String(spans.length).length),'0');
      return new File([archive.slice(start,end)],name+'.mp4',{type:'video/mp4'});
    });
    while(files.length&&!navigator.canShare({files}))files.pop();
    if(!files.length){
      button.hidden=true;
      if(index)message.textContent='Для остальных клипов используйте ZIP.';
      return;
    }
    const end=index+files.length;
    button.textContent=end===spans.length&&!index?'Поделиться клипами':
      'Поделиться · '+(index+1)+(files.length>1?'–'+end:'')+' из '+spans.length;
    button.hidden=false;
    button.onclick=async()=>{
      button.disabled=true;
      try{
        await navigator.share({files});
        if(generation!==exportGeneration)return;
        index=end===spans.length?0:end;
        message.textContent='';
        batch();
      }catch(e){
        if(generation===exportGeneration&&e.name!=='AbortError')
          message.textContent='Не удалось передать клипы. Скачайте ZIP.';
      }finally{button.disabled=false}
    };
  }
  button.disabled=false;
  batch();
}

function prepareCapcut(archive,meta){
  const generation=exportGeneration,note=$('capcutNote');
  try{prepareSharing(archive,meta.clipFiles,generation)}catch{ /* ZIP is always available */ }
  async function prepare(){
    try{
      const project=await window.capcutProject(archive,meta);
      if(generation!==exportGeneration)return;
      $('capcut').href=link(project);
      $('capcut').hidden=false;
      note.textContent='Проект для CapCut на Windows · экспериментальный формат. Прямой импорт на iPhone не подтверждён.';
    }catch{
      if(generation!==exportGeneration)return;
      note.textContent='Не удалось собрать проект CapCut. Доступен обычный ZIP.';
    }
    note.hidden=false;
  }
  if(meta.width&&meta.height||player.videoWidth)prepare();
  else player.onloadedmetadata=prepare;
}
