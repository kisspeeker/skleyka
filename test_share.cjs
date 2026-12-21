const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('iOS receives only the numbered clips in timeline order',{timeout:3000},async()=>{
  // Stored ZIP headers used by clipFiles. Deliberately scramble the entries.
  const parts=[];
  const order=Array.from({length:15},(_,i)=>String(i+1).padStart(3,'0')+'.mp4');
  for(const name of ['preview.mp4','captions.srt',...order.map(n=>'clips/'+n).reverse()]){
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt32LE(name.length,18);
    header.writeUInt32LE(name.length,22);
    header.writeUInt16LE(name.length,26);
    parts.push(header,name,name);
  }
  const ui={capcut:{},capcutNote:{dataset:{},querySelector:()=>null},shareClips:{dataset:{}}};
  let ready,shared;
  const prepared=new Promise(resolve=>{ready=resolve});
  const navigator={userAgent:'iPhone',canShare(data){
    if(data.files.length>1)ready();
    return true;
  },share(data){shared=data.files}};
  const context={t:key=>key,navigator,File,TextDecoder,AbortController,$:id=>ui[id]};
  vm.runInNewContext(fs.readFileSync(__dirname+'/web/export.js','utf8'),context);
  context.prepareCapcut(new Blob(parts),{count:15,files:{'preview.mp4':[0,1]}});
  await prepared;
  await ui.shareClips.onclick();
  assert.deepEqual(Array.from(shared,f=>f.name),order);
  for(const [i,f] of shared.entries()){
    assert.equal(f.type,'video/mp4');
    assert.equal(await f.text(),'clips/'+order[i]);
    if(i)assert.equal(f.lastModified-shared[i-1].lastModified,2000);
  }
});
