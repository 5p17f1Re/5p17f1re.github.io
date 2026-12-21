// Exercise a disposable copy so a test can never overwrite the designer's draft or master.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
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
    const load=async id=>{
      const response=await fetch(url+id+'/');
      assert.equal(response.status,200);
      const html=await response.text();
      return JSON.parse(html.match(/window.menuStudio=(.*?)<\/script>/)[1]);
    };
    const studio=await load('lollipops');
    const before=await load('hearts');
    const post=(id,action,settings,extra={})=>fetch(url+id+'/'+action,{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Avgvst-Studio':studio.token},
      body:JSON.stringify({settings,revision:studio.revision,...extra})});
    assert.equal((await fetch(url+'lollipops/save',{method:'POST'})).status,403);
    const draft=structuredClone(studio.settings);
    draft.color=draft.color==='rose'?'mint':'rose';
    const result=await post('lollipops','save',draft);
    assert.equal(result.status,200);
    assert.deepEqual((await load('lollipops')).settings,draft);
    assert.deepEqual((await load('hearts')).settings,before.settings);
    const published=await (await fetch(url+'assets/lollipops/config.js')).text();
    assert.ok(published.includes('"color":"'+draft.color+'"'));
    assert.equal((await post('lollipops','save',studio.settings)).status,409);
    const name='Test '+Date.now();
    const res=await post('lollipops','preset',draft,{name});
    assert.equal(res.status,200);
    assert.ok((await load('lollipops')).presets.some(p=>p.name===name));
    if(process.argv.includes('--preview')){
      const frame=await post('lollipops','preview',draft,{angle:20});
      assert.equal(frame.headers.get('content-type'),'image/png');
      assert.ok((await frame.arrayBuffer()).byteLength>1000);
    }
    console.log('Isolated workshop save, object independence, preset and stale draft checks OK');
  }finally{server.close()}
});
