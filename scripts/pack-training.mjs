// Bundle the current public training page and local catalog into a single HTML file.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

const output=path.resolve(process.argv[2] || 'cache/A06-training.html');
process.chdir(fileURLToPath(new URL('../public/a06/', import.meta.url)));
if (!fs.existsSync('../data/merged.json')) {
  throw new Error('缺少图鉴，请先运行 npm run update -- --data-only');
}
const text=f=>fs.readFileSync(f,'utf8');
const data=f=>fs.readFileSync(f).toString('base64');
const frames=Object.fromEntries(fs.readdirSync('frames').filter(x=>x.endsWith('.webp')).map(n=>[n.replace('.webp',''),data('frames/'+n)]));
// Dependencies appear before their importers so their Blob URLs are already assigned.
const scripts=['equipment','skills','rooms','ui','sequence','settings','player','modifiers','simulation','lab','bench','app'];
const source={};
for (const name of scripts){
 let js=text(name+'.js')
   .replace("frame.src = 'frames/'+id+'.webp';","frame.src = window.a06Images[id];")
   .replace("scene.src='frames/room.webp'","scene.src=window.a06Images.room")
   .replace("'frames/ready.webp'","window.a06Images.ready")
   .replace("fetch('../data/merged.json')","fetch(window.a06Catalog)")
   .replace("location.href='../';","go('loadout',true);");
 source[name]=js;
}
const code=`
const resource=(value,type)=>URL.createObjectURL(new Blob([value],{type}));
const decode=base64=>{
 const binary=atob(base64), result=new Uint8Array(binary.length);
 for (let i=0;i<binary.length;i++) result[i]=binary.charCodeAt(i);
 return result;
};
window.a06Images=Object.create(null);
for(const [id,pic] of Object.entries(${JSON.stringify(frames)})){
 window.a06Images[id]=resource(decode(pic),'image/webp');
}
document.getElementById('frame').src=window.a06Images.loadout;
document.getElementById('footage').src=resource(decode('${data("sequence.mp4")}'),'video/mp4');
window.a06Catalog=URL.createObjectURL(await new Response(new Blob([decode('${gzipSync(fs.readFileSync('../data/merged.json')).toString('base64')}')]).stream().pipeThrough(new DecompressionStream('gzip'))).blob());
const scripts=Object.create(null);
for(const [key,src] of Object.entries(${JSON.stringify(source)})){
 const code=src.replace(/(['"])\\.\\/(\\w+)\\.js\\1/g,(_,q,name)=>JSON.stringify(scripts[name]));
 scripts[key]=resource(code,'text/javascript;charset=UTF-8');
}
import(scripts.app);
`;
let html=text('index.html').replace('../icons/favicon.svg','data:image/svg+xml;base64,'+data('../icons/favicon.svg'))
   .replace('<link rel="stylesheet" href="./style.css">',() => '<style>'+text('style.css')+'</style>')
   .replace('<link rel="stylesheet" href="./bench.css">',()=>'<style>'+text('bench.css').replace('./frames/loadout.webp','data:image/webp;base64,'+frames.loadout)+'</style>')
   .replace(' src="frames/loadout.webp"','').replace(' src="sequence.mp4"','')
   .replace('<script src="./app.js" type="module"></script>',()=>'<script type="module">'+code.replaceAll('</script','<\\/script')+'</script>');
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,html,{flag:'wx'});
console.log(output);
