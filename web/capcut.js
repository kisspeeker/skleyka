// Experimental CapCut Windows plaintext draft. Schema reference:
// https://github.com/GuanYixuan/pyCapCut (pycapcut 0.0.4). Not an iOS import format.
(()=>{
  'use strict';
  const id=()=>crypto.randomUUID().toUpperCase();
  const encode=text=>new TextEncoder().encode(text);
  const table=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  async function checksum(blob){
    // Older exports lack a stored checksum. Keep the working set bounded.
    let sum=-1;
    for(let pos=0;pos<blob.size;pos+=2097152){
      const data=new Uint8Array(await blob.slice(pos,pos+2097152).arrayBuffer());
      for(let i=0;i<data.length;i++)sum=(sum>>>8)^table[(sum^data[i])&255];
    }
    return ~sum>>>0;
  }

  // Uncompressed ZIP. Reference the existing MP4 Blob without copying its data.
  // Use ZIP64 only when the media size or central directory offset requires it.
  const word=n=>Uint8Array.of(n,n>>>8);
  const dword=n=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24);
  const wide=n=>new Blob([dword(n),dword(Math.floor(n/4294967296))]);
  async function pack(entries){
    const local=[],central=[],limit=0xffffffff;
    let offset=0;
    for(const [filename,data,knownCRC] of entries){
      const name=encode(filename),body=data instanceof Blob?data:new Blob([data]);
      const crc=knownCRC??await checksum(body);
      const large=body.size>=limit,far=offset>=limit;
      const size=dword(large?limit:body.size);
      const fields=large?[wide(body.size),wide(body.size)]:[];
      const extra=values=>values.length?new Blob([word(1),word(values.length*8),...values]):new Blob();
      const header=new Blob([word(large||far?45:20),word(2048),word(0),word(0),word(33),
        dword(crc),size,size,word(name.length)]);
      const ext=extra(fields);
      const start=new Blob([dword(0x04034b50),header,word(ext.size),name,ext]);
      local.push(start,body);
      const tail=extra(far?[...fields,wide(offset)]:fields);
      central.push(dword(0x02014b50),word(45),header,word(tail.size),word(0),word(0),
        word(0),dword(0),dword(far?limit:offset),name,tail);
      offset+=start.size+body.size;
    }
    const directory=new Blob(central),n=entries.length;
    local.push(directory);
    if(offset>=limit){
      local.push(dword(0x06064b50),wide(44),word(45),word(45),dword(0),dword(0),
        wide(n),wide(n),wide(directory.size),wide(offset),
        dword(0x07064b50),dword(0),wide(offset+directory.size),dword(1));
    }
    return new Blob([...local,dword(0x06054b50),dword(0),word(n),word(n),dword(directory.size),
      dword(Math.min(offset,limit)),word(0)],{type:'application/octet-stream'});
  }

  function micros(stamp){
    const [h,m,s,ms]=stamp.split(/[:,.]/).map(Number);
    return ((h*3600+m*60+s)*1000+ms)*1000;
  }
  function draft(meta,srt,width,height){
    const uid=id(),name='Skleyka-'+uid.slice(0,8),time=Date.now()*1000;
    const materials={videos:[],texts:[],speeds:[],audios:[],effects:[],canvases:[],
      transitions:[],audio_fades:[],material_animations:[],stickers:[],filters:[]};
    const track=(type,name)=>({type,name,id:id(),segments:[],attribute:0,flag:0,is_default_name:false});
    const video=track('video','Монтаж'),subs=track('text','Субтитры');
    function segment(track,material,start,duration){
      const speed=id(),text=track===subs;
      materials.speeds.push({id:speed,type:'speed',mode:0,speed:1,curve_speed:null});
      const range={start,duration};
      track.segments.push({
        id:id(),material_id:material,target_timerange:range,source_timerange:text?null:range,
        speed:1,volume:1,last_nonzero_volume:1,visible:true,reverse:false,track_attribute:0,
        track_render_index:0,render_index:text?15000:0,common_keyframes:[],extra_material_refs:[speed],
        enable_adjust:true,enable_color_curves:true,enable_color_wheels:true,enable_lut:true,
        uniform_scale:{on:true,value:1},clip:{alpha:1,rotation:0,flip:{horizontal:false,vertical:false},
          scale:{x:1,y:1},transform:{x:0,y:text?-0.68:0}}
      });
    }
    // One flattened media file, separate editable timeline segments at each cut.
    const media=id(),path='Resources/preview.mp4';
    let seconds=0,duration=0;
    for(const len of meta.lengths){
      seconds+=Number(len);
      const next=Math.round(seconds*1e6);
      if(!Number.isSafeInteger(next)||next<=duration)throw Error('Некорректная длина клипа');
      segment(video,media,duration,next-duration);
      duration=next;
    }
    materials.videos.push({id:media,material_id:media,local_material_id:id(),path,media_path:'',
      material_name:'preview.mp4',type:'video',category_name:'local',category_id:'',has_audio:true,
      duration,width,height,check_flag:63487,crop_ratio:'free',crop_scale:1,
      crop:{upper_left_x:0,upper_left_y:0,upper_right_x:1,upper_right_y:0,
        lower_left_x:0,lower_left_y:1,lower_right_x:1,lower_right_y:1}});
    for(const block of srt.trim().split(/\r?\n\s*\r?\n/)){
      const [,times,...lines]=block.split(/\r?\n/);
      if(!times||!lines.length)continue;
      const text=lines.join('\n'),[start,end]=times.split(/\s+-->\s+/).map(micros);
      const length=Math.min(end,duration)-start;
      if(!(length>0))continue;
      const material=id();
      const style={range:[0,text.length],size:7,bold:true,italic:false,underline:false,strokes:[],
        fill:{alpha:1,content:{render_type:'solid',solid:{alpha:1,color:[1,1,1]}}}};
      materials.texts.push({id:material,type:'text',content:JSON.stringify({text,styles:[style]}),
        alignment:1,typesetting:0,line_feed:1,line_max_width:0.92,force_apply_line_max_width:false,
        letter_spacing:0,line_spacing:0.02,global_alpha:1,check_flag:7});
      segment(subs,material,start,length);
    }
    const platform={app_id:359289,app_source:'cc',app_version:'6.7.0',os:'windows'};
    const content={id:uid,name,duration,materials,tracks:subs.segments.length?[video,subs]:[video],
      canvas_config:{width,height,ratio:'original',background:null},fps:Number(meta.fps)||30,
      version:360000,new_version:'140.0.0',platform,last_modified_platform:platform,
      color_space:0,source:'default',create_time:time,update_time:time,config:{},
      keyframes:{videos:[],texts:[],audios:[],effects:[],stickers:[],filters:[],adjusts:[],handwrites:[]},
      relationships:[],keyframe_graph_list:[],render_index_track_mode_on:false};
    const info={draft_id:uid,draft_name:name,draft_fold_path:'',draft_root_path:'',draft_cover:'',
      draft_is_invisible:false,draft_materials:[],draft_materials_copied_info:[],
      draft_segment_extra_info:[],tm_duration:duration,tm_draft_create:time,tm_draft_modified:time};
    return {content,info,name,path};
  }

  window.capcutProject=async function(archive,meta){
    const video=archive.slice(...meta.files['preview.mp4'],'video/mp4');
    const srt=meta.files['captions.srt']?await archive.slice(...meta.files['captions.srt']).text():'';
    const width=meta.width||document.querySelector('video')?.videoWidth;
    const height=meta.height||document.querySelector('video')?.videoHeight;
    if(!width||!height||!meta.lengths?.length)throw Error('Не удалось определить параметры видео');
    const {content,info,name,path}=draft(meta,srt,width,height);
    const help=[
      'Экспериментальный проект CapCut для Windows. Прямой импорт на iPhone не подтверждён.',
      '1. В настройках CapCut найдите папку хранения проектов (CapCut Drafts). Закройте CapCut.',
      '2. Распакуйте архив и скопируйте папку '+name+' целиком в папку проектов. Не заменяйте существующие проекты.',
      '3. Откройте CapCut и найдите '+name+'. Если видео не найдено, привяжите файл '+path+' из этой папки.',
      'Склейки доступны как отдельные отрезки одного видео. Исходная скорость и звук уже применены.',
      'Если редактор не видит проект, его версия может не поддерживать открытые JSON-черновики. Используйте обычный ZIP.'
    ].join('\r\n');
    return pack([['README.txt','\uFEFF'+help],[name+'/draft_content.json',JSON.stringify(content)],
      [name+'/draft_meta_info.json',JSON.stringify(info)],[name+'/'+path,video,meta.previewCRC]]);
  };
})();
