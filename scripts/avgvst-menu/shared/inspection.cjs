const fs=require('node:fs');
const path=require('node:path');
const {page}=require('./render.cjs');

// The workshop and performance comparison share the storefront's header
// and animated rail. Only these two tools need a full-size turntable.
module.exports=function inspection(){
  const source=fs.readFileSync(path.join(page,'index.html'),'utf8');
  const view=fs.readFileSync(path.join(__dirname,'inspection.html'),'utf8');
  return source.replace('<body class="collection">','<body>')
    .replace(/    <button class="collection-toggle"[\s\S]*?<\/button>\n/,'')
    .replace('<div class="rail" id="collection-links">','<div class="rail">')
    .replace('  <link rel="stylesheet" href="three/dist/demo.css">','')
    .replace('  <script src="three/dist/demo.js"></script>','')
    .replace(/  <main class="beads-intro"[\s\S]*?<\/main>\n/,()=>view);
};
