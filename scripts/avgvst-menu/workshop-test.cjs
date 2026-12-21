// Exercise a disposable copy so a test can never overwrite the designer's draft or master.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const sharp=require('sharp');
const {temporary,page}=require('./shared/render.cjs');

module.exports=()=>temporary(async root=>{
  const dir=path.join(root,'scripts','avgvst-menu');
  const site=path.join(root,'public','a','menu');
  fs.cpSync(__dirname,dir,{recursive:true});
  fs.cpSync(page,site,{recursive:true});
  fs.symlinkSync(path.resolve(__dirname,'../../node_modules'),path.join(root,'node_modules'),'dir');
  const server=require(path.join(dir,'server.cjs'))();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    const url=origin+'/a/menu/';
    const controls=await (await fetch(url+'_local/controls.js')).text();
    assert.ok(controls===fs.readFileSync(require.resolve('dialkit/vanilla/browser.js'),'utf8'));
    const editor=await (await fetch(url+'_local/studio.js')).text();
    assert.ok(editor.includes('createDialRoot')&&editor.includes('createDialKit'));
    assert.ok(!editor.includes('mountSlider')&&!editor.includes('studio-panel'));
    const load=async id=>{
      const response=await fetch(url+id+'/');
      assert.equal(response.status,200);
      const html=await response.text();
      assert.ok(!html.includes('studio-panel'));
      assert.ok(html.includes('../_local/controls.js')&&html.includes('../_local/controls.css'));
      const state=JSON.parse(html.match(/window.menuStudio=(.*?)<\/script>/)[1]);
      assert.equal(state.id,id);
      assert.ok(state.names[id]&&state.settings.motion);
      return state;
    };
    const studio=await load('lollipops');
    const others=['hearts','beads','echo'];
    const before=await Promise.all(others.map(load));
    const post=(id,action,settings,extra={})=>fetch(url+id+'/'+action,{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Avgvst-Studio':studio.token},
      body:JSON.stringify({settings,revision:studio.revision,...extra})});
    assert.equal((await fetch(url+'lollipops/save',{method:'POST'})).status,403);
    const draft=structuredClone(studio.settings);
    draft.color=draft.color==='rose'?'mint':'rose';
    const result=await post('lollipops','save',draft);
    assert.equal(result.status,200);
    assert.deepEqual((await load('lollipops')).settings,draft);
    for(const entry of before)assert.deepEqual((await load(entry.id)).settings,entry.settings);
    const published=await (await fetch(url+'assets/lollipops/config.js')).text();
    assert.ok(published.includes('"color":"'+draft.color+'"'));
    assert.equal((await post('lollipops','save',studio.settings)).status,409);
    const name='Test '+Date.now();
    const res=await post('lollipops','preset',draft,{name});
    assert.equal(res.status,200);
    assert.ok((await load('lollipops')).presets.some(p=>p.name===name));
    if(process.argv.includes('--preview')){
      const preview=async ({id,settings})=>{
        const frame=await post(id,'preview',settings,{angle:20});
        assert.equal(frame.status,200,'Preview '+id);
        assert.equal(frame.headers.get('content-type'),'image/png');
        const image=Buffer.from(await frame.arrayBuffer());
        const {width,height,hasAlpha}=await sharp(image).metadata();
        assert.deepEqual([width,height,hasAlpha],[432,504,true],id);
        assert.ok(image.length>1000);
        return image;
      };
      // All renderers compile a binary named "model". Reuse each after the others
      // have compiled to detect a cache directory accidentally shared between IDs.
      const images=new Map();
      for(const entry of [studio,...before]){
        const image=await preview(entry);
        for(const other of images.values())assert.ok(!other.equals(image),'Duplicate preview '+entry.id);
        images.set(entry,image);
      }
      for(const [entry,image] of images){
        assert.ok((await preview(entry)).equals(image),'Wrong renderer reused for '+entry.id);
      }
      console.log('Four independent preview renderers OK');
    }
    console.log('Isolated workshop save, object independence, preset and stale draft checks OK');
  }finally{server.close()}
});
