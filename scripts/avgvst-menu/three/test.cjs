const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {once} = require('node:events');
const {page} = require('../shared/render.cjs');

const parts={
  beads:['Sleeve','Divider','Rods','Beads'],
  hearts:['Heart','YES','NO'],
  lollipops:['Glass','SilverPin'],
  echo:['Echo']
};

async function verify(){
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const {Box3,Vector3}=await import('three');
  const server=require('../server.cjs')();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const base='http://127.0.0.1:'+server.address().port+'/a/menu/three';
    const preview=await fetch(base+'?engine=three&model=hearts');
    assert.equal(preview.url,base+'/?engine=three&model=hearts');
    const html=await preview.text();
    assert.ok(html.includes('dist/demo.js')&&html.includes('Замерить FPS'));
    for(const name of ['demo.js','demo.css','collection.js','dials.js','dials.css']){
      const res=await fetch(base+'/dist/'+name);
      assert.equal(res.status,200);
      assert.ok((await res.text()).length>1000);
    }
    let bytes=0;
    for(const [id,expected] of Object.entries(parts)){
      const filename='models/'+id+'.glb';
      const response=await fetch(base+'/'+filename);
      assert.equal(response.headers.get('content-type'),'model/gltf-binary');
      const buffer=await response.arrayBuffer();
      assert.deepEqual(Buffer.from(buffer),await fs.readFile(path.join(page,'three',filename)));
      bytes+=buffer.byteLength;
      const {scene}=await new GLTFLoader().parseAsync(buffer,'');
      const names=[];
      scene.traverse(m=>{
        if(!m.isMesh)return;
        names.push(m.material.name);
        assert.ok(m.geometry.index.count>0);
        const {normal,position,_groove}=m.geometry.attributes;
        assert.equal(normal.count,position.count);
        if(['beads','echo'].includes(id))assert.equal(_groove.count,position.count);
        if(m.name==='Beads')assert.equal(m.count,108);
        if(m.name==='Rods')assert.equal(m.count,36);
      });
      assert.deepEqual(names.sort(),[...expected].sort());
      const size=new Box3().setFromObject(scene).getSize(new Vector3());
      assert.ok(size.x>5&&size.x<30&&size.y>8&&size.y<30,id+' scale in mm');
    }
    console.log('Three.js · four GLB files, '+bytes+' bytes, named parts, scale and instance counts OK');
    const models=path.join(page,'three','models');
    const files=(await fs.readdir(models)).filter(name=>name.endsWith('.glb'));
    for(const name of files){
      const full=await fs.readFile(path.join(models,name));
      const data=await (await fetch(base+'/models/nav/'+name)).arrayBuffer();
      assert.ok(data.byteLength<full.length,name+' thumbnail should be smaller');
      const original=(await new GLTFLoader().parseAsync(new Uint8Array(full).buffer,'')).scene;
      const preview=(await new GLTFLoader().parseAsync(data,'')).scene;
      assert.equal(preview.children.length,original.children.length);
      for(const src of original.children){
        const copy=preview.getObjectByName(src.name);
        assert.equal(copy.material.name,src.material.name);
        assert.equal(copy.count,src.count);
        const {attributes,index}=copy.geometry;
        assert.deepEqual(Object.keys(attributes).sort(),Object.keys(src.geometry.attributes).sort());
        for(const a of Object.values(attributes))assert.equal(a.count,attributes.position.count);
        assert.ok(index.count>0 && index.count%3===0);
        assert.ok(index.array.every(i=>i<attributes.position.count));
        if(['YES','NO'].includes(src.name))assert.equal(index.count,src.geometry.index.count);
        const bounds=new Box3().setFromObject(src),lod=new Box3().setFromObject(copy);
        assert.ok(bounds.min.distanceTo(lod.min)<.15 && bounds.max.distanceTo(lod.max)<.15,name+' / '+src.name);
      }
    }
    console.log('Menu · '+files.length+' simplified GLBs, bounds, materials, instances and lettering OK');
  } finally {server.close()}
}
verify().catch(e=>{console.error(e);process.exitCode=1});
