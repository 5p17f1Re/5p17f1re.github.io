const fs=require('node:fs');
const path=require('node:path');
const {page}=require('./shared/render.cjs');
const read=f=>fs.readFileSync(path.join(page,f));
const text=f=>read(f).toString('utf8');
const types={png:'image/png',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',woff2:'font/woff2',otf:'font/otf'};
const uri=f=>'data:'+types[f.split('.').at(-1)]+';base64,'+read(f).toString('base64');
const inlineScript=source=>'<script>'+source.replace(/  <link rel="preload" [^>]+as="font"[^>]*>\n/g,'')
    .replace(/<\/script/gi,'<\\/script')+'</script>';
function pack(source=text('index.html')){
  const embedded={};
  const detail=source.includes('class="scene"');
  for(const entry of fs.readdirSync(path.join(page,'assets'),{recursive:true})){
    if(!entry.includes(path.sep)||!/[.](webp|png)$/.test(entry))continue;
    if(!detail&&!/(icon\.png|turn\.webp)$/.test(entry))continue;
    const rel='assets/'+entry.split(path.sep).join('/');
    embedded[rel]=uri(rel);
  }
  const models={};
  if(!detail)for(const file of fs.readdirSync(path.join(page,'three/models/nav'))){
    if(file.endsWith('.glb'))models[file.slice(0,-4)]=read('three/models/nav/'+file).toString('base64');
  }
  const css=text('menu.css').replace(/url\(["'](assets\/[^'"]+)['"]\)/g,(_,p)=>'url("'+uri(p)+'")');
  const html=source.replace(/  <link rel="preload" [^>]+as="font"[^>]*>\n/g,'')
    .replace(/<script src="(assets\/[^"]+.js)"><\/script>/g,(_,p)=>inlineScript(text(p)))
    .replace(/src="(assets\/[^"]+)"/g,(_,p)=>'src="'+uri(p)+'"')
    .replace('<link rel="stylesheet" href="menu.css">',()=>'<style>'+css+'</style>')
    .replace('<script src="three/dist/collection.js"></script>',()=>inlineScript(text('three/dist/collection.js')))
    .replace('</body>',()=>detail?'</body>':'<style>'+text('three/dist/dials.css')+'</style>'+inlineScript(text('three/dist/dials.js'))+'</body>')
    .replace('<script src="menu.js"></script>',()=>inlineScript('window.menuModels='+JSON.stringify(models)+';window.menuAssets='+JSON.stringify(embedded)+';')+'\n'+inlineScript(text('menu.js')));
  if (/\s(src|href)="(assets\/|menu\.(js|css)|three\/dist\/)|url\(["']?assets\//.test(html))throw Error('Local assets left in the page');
  return html;
}
module.exports=pack;
if(require.main===module){
  fs.writeFileSync(path.resolve(__dirname,'../../AVGVST-Menu.html'),pack());
  console.log('AVGVST-Menu.html');
}
