'use strict';
async function cloudDraft(archive,meta){
  const width=meta.width||player.videoWidth,height=meta.height||player.videoHeight;
  if(!width||!height||!meta.lengths?.length)throw Error('Не удалось определить параметры видео');
  const segments=[{id:'draft',type:'DRAFT',attributes:{width,height,ratio_type:'custom'}}];
  function add(type,start,end,attributes,layout){
    if(end>start)segments.push({id:'item-'+segments.length,parent_id:'draft',type,attributes,layout,
      timeline:{'start.ms':start,'duration.ms':end-start}});
  }
  let seconds=0,start=0;
  for(const len of meta.lengths){
    seconds+=Number(len);
    const end=Math.round(seconds*1000);
    add('VIDEO',start,end,{meta_type:'video','start.ms':start,volume:1},{layer:0});
    start=end;
  }
  const span=meta.files['captions.srt'];
  if(span){
    const srt=await archive.slice(...span).text();
    const ms=stamp=>{
      const [h,m,s,f]=stamp.split(/[:,.]/).map(Number);
      return ((h*60+m)*60+s)*1000+f;
    };
    for(const block of srt.trim().split(/\r?\n\s*\r?\n/)){
      const [,times,...lines]=block.split(/\r?\n/);
      if(!times||!lines.length)continue;
      const [from,to]=times.split(/\s+-->\s+/).map(ms);
      add('TEXT',from,Math.min(to,start),{content:lines.join('\n'),font_size:6,text_color:'#FFFFFF',alignment:1},
          {layer:1,position_y:-0.7});
    }
  }
  return JSON.stringify({version:'0.1.0',segments});
}
