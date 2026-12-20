import {build} from 'esbuild';
import fs from 'node:fs';
const fonts={'rubik':800,'playfair-display':400,'unbounded':800,'jost':300};
let code="export {Input,BlobSource,MP4,Conversion,Output,BufferTarget,Mp4OutputFormat,QUALITY_HIGH} from 'mediabunny';\n"+
"export {ZipReader,ZipWriter,BlobReader,BlobWriter} from '@zip.js/zip.js';\nexport const fonts={};\n";
for(const [name,weight] of Object.entries(fonts)){
  const base='node_modules/@fontsource/'+name;
  code+='fonts["'+name+'"]=[];\n';
  for(const script of ['latin','cyrillic']){
    const data=fs.readFileSync(base+'/files/'+name+'-'+script+'-'+weight+'-normal.woff2');
    code+='fonts["'+name+'"].push("'+data.toString('base64')+'");\n';
  }
}
for(const name of ['mediabunny','@zip.js/zip.js',...Object.keys(fonts).map(f=>'@fontsource/'+f)]){
  fs.copyFileSync('node_modules/'+name+'/LICENSE','licenses/'+name.split('/').pop()+'.txt');
}
await build({stdin:{contents:code,resolveDir:process.cwd()},format:'esm',bundle:true,minify:true,
  outfile:'../web/decor-vendor.js',banner:{js:'/* Mediabunny MPL-2.0, zip.js BSD, Fontsource OFL. See decor/licenses */'}});
