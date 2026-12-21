const fs=require('node:fs');
const path=require('node:path');
const {page}=require('./shared/render.cjs');
const read=f=>fs.readFileSync(path.join(page,f));
const text=f=>read(f).toString('utf8');
const types={png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const uri=f=>'data:'+types[f.split('.').at(-1)]+';base64,'+read(f).toString('base64');
function pack(){
  const embedded={};
  for(const entry of fs.readdirSync(path.join(page,'assets'),{recursive:true})){
    if(!entry.includes(path.sep)||!/[.](webp|png)$/.test(entry))continue;
    const rel='assets/'+entry.split(path.sep).join('/');
    embedded[rel]=uri(rel);
  }
  const css=text('menu.css').replace(/url\(["'](assets\/[^'"]+)['"]\)/g,(_,p)=>'url("'+uri(p)+'")');
  const html=text('index.html').replace(/<script src="(assets\/[^"]+.js)"><\/script>/g,(_,p)=>'<script>'+text(p)+'</script>')
    .replace(/src="(assets\/[^"]+)"/g,(_,p)=>'src="'+uri(p)+'"')
    .replace('<link rel="stylesheet" href="menu.css">',()=>'<style>'+css+'</style>')
    .replace('<script src="menu.js"></script>',()=>'<script>window.menuAssets='+JSON.stringify(embedded)+';</script>\n<script>'+text('menu.js')+'</script>');
  if (/(src|href)="(assets\/|menu\.(js|css))|url\(["']?assets\//.test(html))throw Error('Local assets left in the page');
  return html;
}
module.exports=pack;
if(require.main===module){
  fs.writeFileSync(path.resolve(__dirname,'../../AVGVST-Menu.html'),pack());
  console.log('AVGVST-Menu.html');
}
