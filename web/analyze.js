// Work in a fixed coordinate space. Reject bright scenery without text-like strokes.
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
export function detect(pixels){
  const rows=[];
  for(let y=100;y<470;y++){
    let best=null,start=-1,white=0,dark=0,edges=0,last=-1;
    for(let x=0;x<=270;x++){
      const i=(270*y+x)*4;
      const bright=x<270&&Math.min(pixels[i],pixels[i+1],pixels[i+2])>210;
      if(bright){
        if(start<0)start=x;
        white++;last=x;
      }else if(start>=0){
        if(pixels[i+1]<110){dark++;if(pixels[i-3]>=110)edges++}
      }
      if(start>=0&&(x-last>12||x===270)){
        const width=last-start+1;
        if(width>=32&&width<265&&white>width*.43&&Math.abs(start+last-270)<55&&(!best||best.width<width))
          best={y,width,ink:edges>=3&&dark>=5};
        start=-1;white=dark=edges=0;
      }
    }
    if(best)rows.push(best);
  }
  const bands=[];
  for(const row of rows){
    let b=bands.at(-1);
    if(!b||row.y>b.end+1){b={start:row.y,lines:[],ink:0};bands.push(b)}
    b.end=row.y;b.lines.push(row.width);
    if(row.ink)b.ink++;
  }
  const valid=bands.filter(b=>b.ink>=3&&b.lines.length>=10&&b.lines.length<=85);
  if(!valid.length)return;
  const main=valid.reduce((a,b)=>a.ink>b.ink?a:b);
  const near=valid.filter(b=>b.start<=main.end+10&&b.end>=main.start-10);
  const top=near[0].start,bottom=near.at(-1).end;
  const widths=main.lines;
  const strips=near.length>1||Math.abs(median(widths.slice(0,widths.length/2))-median(widths.slice(widths.length/2)))>18;
  const lines=near.length>1?near.length:bottom-top>36?2:1;
  return {box:strips?'lines':'block',y:(top+bottom)/9.6,size:(bottom-top+1)/lines/1.45/4.8};
}
export function consensus(samples){
  let best=[];
  for(const s of samples){
    const group=samples.filter(t=>t.box===s.box&&Math.abs(t.y-s.y)<4&&Math.abs(t.size-s.size)<2);
    if(group.length>best.length)best=group;
  }
  if(best.length<5)return null;
  return {matches:best.length,box:best[0].box,y:Math.round(median(best.map(s=>s.y))),
    size:Math.max(2,Math.min(8,Math.round(median(best.map(s=>s.size))*10)/10))};
}
export async function analyze(file,signal,progress){
  const v=document.createElement('video'),c=document.createElement('canvas');
  c.width=270;c.height=480;
  const ctx=c.getContext('2d',{willReadFrequently:true}),samples=[];
  v.muted=true;v.playsInline=true;v.preload='auto';
  const url=URL.createObjectURL(file);
  function wait(event){
    return new Promise((resolve,reject)=>{
      function finish(ok){
        clearTimeout(timer);
        v.removeEventListener(event,done);v.removeEventListener('error',fail);
        signal.removeEventListener('abort',fail);
        if(ok)resolve();else reject(Error('Не удалось прочитать референс'));
      }
      const done=()=>finish(true),fail=()=>finish(false),timer=setTimeout(fail,10000);
      v.addEventListener(event,done);v.addEventListener('error',fail);
      signal.addEventListener('abort',fail);
    });
  }
  try{
    const ready=wait('loadedmetadata');v.src=url;await ready;
    for(let i=0;i<20;i++){
      signal.throwIfAborted();
      const seek=wait('seeked');v.currentTime=v.duration*(i+.5)/20;await seek;
      ctx.drawImage(v,0,0,270,480);
      const hit=detect(ctx.getImageData(0,0,270,480).data);
      if(hit)samples.push(hit);
      progress(i+1);
    }
    return consensus(samples);
  }finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url)}
}
