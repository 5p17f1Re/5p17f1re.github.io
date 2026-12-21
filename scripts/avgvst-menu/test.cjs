/* Functional tests of the source and packaged versions, with mocked timing and canvas. */
const {JSDOM}=require('jsdom');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),sharp=require('sharp');
const resolve=p=>path.join('public/a/menu',p);
const files=new Map();
const shades=Object.keys(require('./objects/lollipops/material.cjs').palettes);
const {ids,read,validate}=require('./shared/settings.cjs');
const {version,config,modelFor}=require('./build.cjs');
const settings=read('lollipops');
const collections=['hearts','beads','lollipops','echo'];
async function assets(){
 let frames=0;
 for(const rel of fs.readdirSync(resolve('assets'),{recursive:true})){
   if(!rel.match(/\.(webp|png|svg)$/))continue;
   const file='assets/'+rel,bin=fs.readFileSync(resolve(file));
   const img=sharp(bin),{width,height}=await img.metadata();
   if(rel.endsWith('turn.webp')){
     const [object,variant]=rel.split('/');
     const count=/^lollipops\/0[123]\//.test(rel)?144:288;
     frames+=count;
     assert.equal(width,count===144?2496:3744);assert.equal(height,count===144?3072:4096);
     const {data,info}=await img.ensureAlpha().raw().toBuffer({resolveWithObject:true});
     assert.equal(info.channels,4);
     if(object==='lollipops'&&shades.includes(variant)){
       const opaque=(x,y)=>data[4*(y*width+x)+3]>127;
       assert.ok(!opaque(104,0) && opaque(104,255) && !opaque(75,255),'The stem runs to the lower crop');
       const span=Array.from({length:256},(_,y)=>y).filter(y=>opaque(80,y));
       assert.ok(Math.abs(span[0]+span.at(-1)-255)<=1,'The glass is centred');
       assert.ok(data[4*(128*width+11)+3]>0 && data[4*(128*width+11)+3]<255,'The edge is soft');
     }
     const areas=[];
     const fixedOutline=object==='lollipops'&&count===288;
     for(let k=0;k<count;k++){
       const start=k%(width/208)*208+Math.floor(k/(width/208))*width*256;
       let area=0,top=0;
       for(let y=0;y<256;y++)for(let x=0;x<208;x++){
        const a=data[4*(start+y*width+x)+3];
        if(a>127){area++;if(y===0)top++}
        if(fixedOutline)assert.equal(a,data[4*(y*width+x)+3]);
       }
       assert.ok(area>1600,rel+' empty frame '+k);
       if(object==='echo')assert.ok(top>0,'Echo should extend above the top crop in frame '+k);
       areas.push(area);
     }
     if(object==='hearts'){
       // Both faces should be visible at a half turn and edge-on at the quarter turns.
       assert.ok(Math.max(areas[72],areas[216])<Math.min(areas[0],areas[144]));
     }
   } else if(/\/\d\.webp/.test(rel)){
     assert.deepEqual([width,height],[2304,4032]);
     await img.resize(96).raw().toBuffer();
   }
   files.set(file,{width,height,bin});
 }
 for(const object of collections){
   for(const variant of object==='lollipops'?shades:['default']){
     const dir='assets/'+object+'/'+variant+'/';
     for(const file of ['icon.png','poster.webp','turn.webp','0.webp','1.webp','2.webp','3.webp']){
       assert.ok(files.has(dir+file),'Missing '+dir+file);
     }
   }
 }
 console.log('Decoded and checked '+files.size+' assets including '+frames+' menu frames');
}
async function run(one){
 const text=one?require('./pack.cjs')():fs.readFileSync(resolve('index.html'),'utf8');
 const dom=new JSDOM(text,{runScripts:'outside-only',pretendToBeVisual:true,url:one?'file:///local/AVGVST-Menu.html':'https://example.test/a/menu/'});
 const win=dom.window,d=win.document,$=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 const small=$('.lollipops canvas'),hero=$('.scene canvas'),scene=$('.scene'),rail=$('.collections'),link=$('.lollipops');
 const links=all('.rail [data-object]');
 assert.deepEqual(links.map(a=>a.dataset.object),collections);
 for(const a of links)assert.ok(a.querySelector('.art > img')&&a.querySelector('.art > canvas'));
 const cb=new Map(),origins=new Map();
 let time=0,id=0,mode=false,visible=true,defer=false,waiting=[],lastBig,lastSmall,lastIndex,drawCount=0;
 const flush=()=>new Promise(r=>setImmediate(r));
 const reduce=Object.assign(new win.EventTarget(),{matches:false});
 win.matchMedia=()=>reduce;
 win.performance.now=()=>time;
 win.requestAnimationFrame=f=>{cb.set(++id,f);return id};
 win.cancelAnimationFrame=i=>cb.delete(i);
 function advance(n,hz=60){for(let i=0;i<n;i++){time+=1000/hz;let frames=[...cb.values()];cb.clear();frames.forEach(f=>f(time))}}
 const ev=(target,type,props={})=>target.dispatchEvent(Object.assign(new win.Event(type,{bubbles:true,cancelable:true}),props));
 const key=(name,code)=>ev(d.body,'keydown',{key:name,code});
 for(const [el,k,val] of [[rail,'clientWidth',375],[rail,'scrollWidth',600],[link,'offsetLeft',300],[link,'offsetWidth',150],[scene,'clientWidth',400]])Object.defineProperty(el,k,{value:val});
 Object.defineProperty(d,'hidden',{get:()=>!visible});scene.setPointerCapture=()=>{};
 link.matches=()=>mode;
 win.Image=class{
   set src(v){
    this._src=v;this.file=origins.get(v)||v;const f=files.get(this.file);
    assert.ok(f,'missing image '+this.file.slice(0,55));
    const done=()=>{this.complete=true;this.naturalWidth=f.width;this.naturalHeight=f.height;this.onload?.()};
    if(defer)waiting.push(done);else queueMicrotask(done);
   }
   get src(){return this._src}
 };
 function context(canvas){
   return {clearRect(){},globalAlpha:1,drawImage(img,x,y,w,h,dx,dy,dw,dh){
     assert.ok(img.complete);assert.ok(x>=0&&y>=0&&x+w<=img.naturalWidth&&y+h<=img.naturalHeight);
     assert.deepEqual([dx,dy,dw,dh],[0,0,canvas.width,canvas.height]);assert.ok(this.globalAlpha>0&&this.globalAlpha<=1);
     if(canvas===hero)lastBig=img.file;
     else{
       const object=canvas.closest('[data-object]').dataset.object;
       assert.ok(img.file.startsWith('assets/'+object+'/'),object+' received '+img.file);
       lastSmall=img.file;
       lastIndex=x/w+y/h*(img.naturalWidth/w);
     }
     drawCount++;
   }}
 }
 win.HTMLCanvasElement.prototype.getContext=function(){return context(this)};
 for(const s of all('script')){
   const code=s.src?fs.readFileSync(resolve(s.getAttribute('src')),'utf8'):s.textContent;
   // Use a fixed test clock profile even when the project's saved speed changes.
   if(s===d.scripts[d.scripts.length-1]){
     for(const object of collections){
       const saved=win.avgvstMenu[object];
       assert.ok(saved?.motion,'Missing motion config for '+object);
       assert.deepEqual(JSON.parse(JSON.stringify(saved.motion)),read(object).motion);
       saved.motion={period:4.8,start:0,inertia:57};
     }
   }
   vm.runInContext(code,dom.getInternalVMContext());
   if(win.menuAssets&&!origins.size)for(const [file,uri] of Object.entries(win.menuAssets)){
     origins.set(uri,file);assert.ok(files.get(file).bin.equals(Buffer.from(uri.split(',')[1],'base64')));
   }
 }
 await flush();advance(2);
 assert.equal(rail.scrollLeft,187.5);
 for(const other of links.filter(a=>a!==link)){
   const canvas=other.querySelector('canvas'),object=other.dataset.object;
   ev(other,'pointerenter',{pointerType:'touch'});advance(12);assert.ok(canvas.hidden);ev(other,'pointerleave');
   ev(other,'pointerenter',{pointerType:'mouse'});advance(12);await flush();advance(2);
   assert.ok(!canvas.hidden&&hero.hidden);
   assert.ok(links.every(a=>a===other||a.querySelector('canvas').hidden));
   assert.equal(scene.getAttribute('aria-valuenow'),'0');
   assert.equal(lastSmall,'assets/'+object+'/default/turn.webp');
   advance(36);
   const first=lastIndex;
   advance(144);
   assert.equal((lastIndex+288-first)%288,144,object+' should reach the opposite face after half a turn');
   ev(other,'pointerleave');advance(60);assert.ok(canvas.hidden);
 }
 const selected=()=>$('.versions [aria-current]').dataset.key;
 const color=()=>$('.colors [aria-current]')?.dataset.color;
 const angle=()=>+scene.getAttribute('aria-valuenow');
 const choose=async hash=>{win.location.hash=hash;ev(win,'hashchange');await flush();advance(2)};
 assert.equal(selected(),'05');assert.equal(color(),settings.color);
 assert.deepEqual(all('[data-color]').map(el=>el.dataset.color).sort(),[...shades].sort());
 for(const [hash,folder] of [['01','01'],['02','02'],['03','03'],['04','04'],...shades.map(s=>['05-'+s,s])]){
    await choose(hash);assert.equal(selected(),hash.slice(0,2));
    assert.equal(scene.dataset.version,selected());
    assert.equal(color(),hash.split('-')[1]);
    for(const preset of all('[data-angle]')){
      preset.click();advance(36);await flush();advance(2);assert.equal(angle(),+preset.dataset.angle);
      if(angle()){assert.ok(lastSmall.includes('/'+folder+'/'));assert.ok(lastBig.includes('/'+folder+'/'))}
    }
    ev(scene,'keydown',{key:'Home'});assert.equal(angle(),0);
    for(const hz of [60,120]){
      ev(link,'pointerenter',{pointerType:'mouse'});advance(hz*.75,hz);
      const a=angle();advance(hz*1.2,hz);assert.equal((angle()+360-a)%360,90);
      advance(hz*3.6,hz);assert.equal(a,angle());
      ev(link,'pointerleave');advance(hz,hz);assert.equal(angle(),0);
    }
    assert.ok(small.hidden&&hero.hidden);
 }
 $('.play').click();advance(72);assert.equal(angle(),90);
 await choose('05-rose');assert.ok(angle()>90);assert.equal($('.play').getAttribute('aria-pressed'),'true');
 $('.play').click();const fixed=angle();await choose('03');assert.equal(angle(),fixed);
 ev(scene,'keydown',{key:'Home'});$('.speed').click();key(' ','Space');advance(36);assert.equal(angle(),90);
 key(' ','Space');$('.speed').click();
 ev(scene,'pointerdown',{button:0,pointerId:1,isPrimary:true,clientX:0});ev(scene,'pointermove',{pointerId:1,clientX:100});assert.equal(angle(),180);
 ev(scene,'lostpointercapture');ev(scene,'keydown',{key:'Home'});
 defer=true;await choose('02');await choose('05-rose');await choose('04');defer=false;waiting.reverse().forEach(fn=>fn());
 await flush();assert.equal(selected(),'04');
 ev(link,'pointerenter',{pointerType:'touch'});advance(10);assert.equal(angle(),0);ev(link,'pointerleave');
 mode=true;ev(link,'focus');advance(12);assert.ok(angle()>0);mode=false;ev(link,'blur');advance(2);ev(link,'pointerenter',{pointerType:'mouse'});advance(22);assert.ok(angle()>0);
 visible=false;ev(d,'visibilitychange');const stopped=angle();advance(6);assert.equal(angle(),stopped);visible=true;ev(d,'visibilitychange');
 reduce.matches=true;ev(reduce,'change');
 for(const a of links){
   ev(a,'pointerenter',{pointerType:'mouse'});advance(30);assert.equal(angle(),0);
   assert.ok(a.querySelector('canvas').hidden);ev(a,'pointerleave');
 }
 $('[data-angle="180"]').click();assert.equal(angle(),180);
 key('1','Digit1');ev(win,'hashchange');await flush();assert.equal(selected(),'01');
 key('5','Digit5');ev(win,'hashchange');await flush();assert.equal(color(),'rose');
 await choose('bad');assert.equal(color(),settings.color);assert.equal($('.lollipops').getAttribute('href'),'https://jewelry-in-august.com/collections/lollipops.html');
 console.log(one?'Portable HTML':'Separated sources','9 variants + switching, hash, keyboard, 60 and 120 Hz, speed and phase continuity, race, hover, drag, hidden, reduced, touch OK',drawCount);
 dom.window.close();
}
(async()=>{
  for(const id of ids()){
    const s=read(id);
    assert.deepEqual(validate(s,s),s);
    const output=fs.readFileSync(resolve('assets/'+id+'/config.js'),'utf8');
    assert.equal(output,config(id,s,version(s,modelFor(id))),'Rebuild '+id);
  }
  await assets();await run(false);await run(true);
  await require('./workshop-test.cjs')();
})().catch(err=>{console.error(err);process.exitCode=1});
