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
     assert.equal(width,count===144?2496:3744);
     assert.equal(height,208*256*count/width);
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
       let area=0,top=0,sy=0,firstY=256,lastY=-1,midWidth=0;
       for(let y=0;y<256;y++)for(let x=0;x<208;x++){
        const a=data[4*(start+y*width+x)+3];
        if(a>127){
          area++;if(y===0)top++;
          sy+=y;firstY=Math.min(firstY,y);lastY=y;
          if(y===128)midWidth++;
        }
        if(fixedOutline)assert.equal(a,data[4*(y*width+x)+3]);
       }
       assert.ok(area>1600,rel+' empty frame '+k);
       if(object==='echo')assert.ok(top>0,'Echo should extend above the top crop in frame '+k);
       if(object==='hearts'){
         assert.ok(firstY>0 && lastY<255,'Heart tip clipped in frame '+k);
         assert.ok(Math.abs(sy/area-127.5)<14,'Off-centre heart in frame '+k);
       }
       if(object==='beads'){
         assert.ok(firstY>0 && lastY<255 && lastY-firstY>152,'Beads stands on its edge');
         assert.ok(!data[4*(start+128*width)+3] && !data[4*(start+128*width+207)+3],'Beads fits the crop');
         if(k===0)assert.ok(midWidth>80 && midWidth<175,'Beads begins at three quarters');
       }
       areas.push(area);
     }
     if(object==='beads'){
       assert.ok(Math.max(...areas)>1.45*Math.min(...areas),'Beads shows both the opening and the band');
     }
     if(object==='hearts'){
       // Both faces should be visible at a half turn and edge-on at the quarter turns.
       assert.ok(Math.max(areas[72],areas[216])<Math.min(areas[0],areas[144]));
     }
   } else if(/\/\d+\.webp/.test(rel)){
     assert.deepEqual([width,height],[2304,4032]);
     await img.resize(96).raw().toBuffer();
   }
   files.set(file,{width,height,bin});
 }
 for(const object of collections){
   for(const variant of object==='lollipops'?shades:['default']){
     const dir='assets/'+object+'/'+variant+'/';
     const sheets=Array.from({length:['beads','hearts'].includes(object)?12:4},(_,i)=>i+'.webp');
     for(const file of ['icon.png','poster.webp','turn.webp',...sheets]){
       assert.ok(files.has(dir+file),'Missing '+dir+file);
     }
   }
 }
 console.log('Decoded and checked '+files.size+' assets including '+frames+' menu frames');
}
async function run(one,inspect){
 const view=require('./shared/inspection.cjs')();
 const text=one?require('./pack.cjs')(view):view;
 const dom=new JSDOM(text,{runScripts:'outside-only',pretendToBeVisual:true,url:one?'file:///local/AVGVST-Menu.html':'https://example.test/a/menu/'});
 const win=dom.window,d=win.document,$=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 const small=$('.lollipops canvas'),hero=$('.scene canvas'),scene=$('.scene'),rail=$('.collections'),link=$('.lollipops');
 if(inspect)win.menuStudio={id:inspect,names:{[inspect]:inspect}};
 const links=all('.rail [data-object]');
 assert.deepEqual(links.map(a=>a.dataset.object),collections);
 for(const a of links)assert.ok(a.querySelector('.art > img')&&a.querySelector('.art > canvas'));
 const cb=new Map(),origins=new Map(),positions=new Map();
 let detailFrame,opacity;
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
    this._src=v;this.file=origins.get(v)||v.replace(/^\.\.\//,'');const f=files.get(this.file);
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
     if(canvas===hero){
       lastBig=img.file;
       detailFrame=Number(path.basename(img.file,'.webp'))*24+x/w+4*y/h;
       opacity=this.globalAlpha;
     }
     else{
       const object=canvas.closest('[data-object]').dataset.object;
       assert.ok(img.file.startsWith('assets/'+object+'/'),object+' received '+img.file);
       lastSmall=img.file;
       lastIndex=x/w+y/h*(img.naturalWidth/w);
       positions.set(object,lastIndex);
       canvas.painted={file:img.file,x,y};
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
       saved.motion={period:4.8,start:0,inertia:57,pull:42,spread:100,settle:620,fade:50,returnMs:480};
     }
   }
   vm.runInContext(code,dom.getInternalVMContext());
   if(win.menuAssets&&!origins.size)for(const [file,uri] of Object.entries(win.menuAssets)){
     origins.set(uri,file);assert.ok(files.get(file).bin.equals(Buffer.from(uri.split(',')[1],'base64')));
   }
 }
 const stroke=(target,x,y,type='mouse')=>ev(target,'pointermove',{pointerType:type,clientX:x+target.getBoundingClientRect().left,clientY:y});
 const over=(target,x,y,type='mouse')=>{
   ev(target,'pointerenter',{pointerType:type,clientX:x+target.getBoundingClientRect().left,clientY:y});
   stroke(target,x,y,type);
 };
 for(const el of [...links,scene]){
   el.getBoundingClientRect=()=>({left:el===scene?0:150*links.indexOf(el),top:0,width:el===scene?432:150,height:el===scene?504:128});
 }
 await flush();advance(2);
 if(inspect){
   // Test the inspected object through a full revolution and a sheet wrap.
   const studio=win.menuStudio, angle=()=>+scene.getAttribute('aria-valuenow');
   const frames=inspect==='echo'?96:288;
   const repeat=1;
   assert.equal($('.'+inspect+' .art').style.getPropertyValue('--scale'),String(read(inspect).framing.scale/100));
   for(const to of [14,31,90,120,180,270,314,343,357,2]){
     studio.goto(to);advance(32);await flush();advance(2);
     assert.equal(angle(),to);assert.equal(opacity,1,'Sharp frame at rest');
     assert.equal(detailFrame,Math.round(to*repeat/360*frames)%frames,inspect+' at '+to);
     assert.ok(lastBig.startsWith('assets/'+inspect+'/default/'));
     if(inspect!=='echo')assert.equal(detailFrame,lastIndex);
     if(inspect==='beads'&&to===120){
       // At this angle the bore faces the camera. Its centre also starts the turn.
       const ring=$('.beads');
       over(ring,73,64);stroke(ring,78,64);advance(6);
       assert.notEqual(angle(),to,'Rotation through the bore');
       assert.ok(ring.hasAttribute('data-turning')&&ring.querySelector('.swing').style.transform);
       ev(ring,'pointerleave');
     }
   }
   const item=$('.'+inspect);
   over(scene,5,252);stroke(scene,inspect==='beads'?118:216,252);advance(4);
   assert.ok($('.scene .swing').style.transform);
   assert.ok(item.hasAttribute('data-turning'));
   advance(33);await flush();advance(3);
   const from=angle();
   ev(scene,'pointerleave');
   if(inspect==='hearts'){
     advance(6);assert.ok(angle()>0&&angle()<from);
     advance(6);assert.ok(angle()>353,'YES should overshoot slightly');
     advance(21);await flush();advance(2);
     assert.equal(angle(),0);assert.ok(hero.hidden);
     // From the opposite half the shortest direction to YES is forward.
     studio.goto(270);advance(36);over(scene,216,252);advance(6);
     const start=angle();
     ev(scene,'pointerleave');advance(6);assert.ok(angle()>start);
     const interrupted=angle();over(scene,216,252);advance(1);
     assert.ok(Math.abs(interrupted-angle())<=1,'Re-entry does not jump');
     ev(scene,'pointerleave');advance(36);await flush();advance(2);
     assert.equal(angle(),0);assert.ok(hero.hidden);
     over(scene,110,220);
     ev(scene,'pointerdown',{button:0,pointerId:3,isPrimary:true,clientX:110,clientY:220});
     ev(scene,'pointermove',{pointerType:'mouse',pointerId:3,buttons:1,clientX:210,clientY:220});
     ev(scene,'lostpointercapture');assert.equal(angle(),90);
     ev(scene,'pointerleave');advance(36);await flush();advance(2);
     assert.equal(angle(),0,'Leaving the frame after a drag also restores YES');
   }else{
     advance(24);await flush();advance(2);
     assert.ok([5,6].includes(angle()-from));assert.equal(opacity,1);
   }
   const stop=angle();
   advance(60);assert.equal(stop,angle());assert.equal(cb.size,0);
   assert.ok(!item.hasAttribute('data-turning'));
   assert.equal($('.scene .swing').style.transform,'');
   console.log(inspect,'detail sheets, framing and release OK');
   dom.window.close();return;
 }
 assert.equal(rail.scrollLeft,187.5);
 const offset=el=>parseFloat(el.querySelector('.swing').style.transform.split('translate(')[1])||0;
 const row=()=>links.map(offset);
 // Only the current cell is active, including its transparent corners.
 over(rail,0,64);stroke(rail,596,64);advance(5);
 for(const target of links){
   over(target,0,5);stroke(target,48,5);
   assert.deepEqual(links.filter(a=>a.hasAttribute('data-turning')),[target]);
   ev(target,'pointerleave');advance(40);
 }
 assert.deepEqual(row(),[0,0,0,0]);
 assert.ok(links.every(a=>!a.hasAttribute('data-turning')&&a.querySelector('canvas').hidden));
 assert.equal(cb.size,0);
 const heart=links[0];
 over(heart,44,64);stroke(heart,100,64);advance(5);
 assert.ok(row()[0]>2&&row()[0]<13,'Gentler contact '+row());
 assert.deepEqual(row().slice(1),[0,0,0]);
 assert.ok(!link.hasAttribute('data-turning')&&small.hidden&&hero.hidden);
 advance(6);stroke(heart,42,64);advance(5);
 assert.ok(row()[0]<-2,'A reversal still responds after the first 110ms');
 stroke(heart,2,64);
 assert.ok(heart.hasAttribute('data-turning'),'The label stays hidden across the whole link');
 ev(heart,'pointerleave');advance(40);await flush();advance(2);
 assert.deepEqual(row(),[0,0,0,0]);
 const traverse=(hz,seconds)=>{
   over(heart,42,64);
   const count=hz*seconds;
   for(let i=1;i<=count;i++){stroke(heart,42+66*i/count,64);advance(1,hz)}
   const displacement=offset(heart);
   assert.deepEqual(row().slice(1),[0,0,0]);
   ev(heart,'pointerleave');advance(hz,hz);
   assert.deepEqual(row(),[0,0,0,0]);assert.equal(cb.size,0);
   return displacement;
 };
 const fast60=traverse(60,.25),fast120=traverse(120,.25),slow=traverse(60,1);
 assert.ok(fast60>slow*1.6&&Math.abs(fast60-fast120)<1,'Speed and sampling rate '+[fast60,fast120,slow]);
 for(const other of links.filter(a=>a!==link)){
   const canvas=other.querySelector('canvas'),object=other.dataset.object;
   const previous=new Map(positions);
   const swing=other.querySelector('.swing');
   assert.equal(other.style.getPropertyValue('--title-fade'),'50ms');
   over(other,0,64,'touch');stroke(other,93,64,'touch');advance(12);
   assert.ok(canvas.hidden&&!other.hasAttribute('data-turning')&&!swing.style.transform);ev(other,'pointerleave');
   over(other,0,64);stroke(other,object==='beads'?52:78,64);advance(4);await flush();advance(1);
   assert.ok(other.hasAttribute('data-turning'));
   const right=swing.style.transform;
   assert.ok(right.includes('translate(')&&offset(other)>.45&&offset(other)<13,object+' '+right);
   assert.ok(links.every(a=>a===other||(!offset(a)&&!a.hasAttribute('data-turning'))));
   assert.ok(!link.querySelector('.swing').style.transform,'The third object stays still');
   advance(11);
   assert.ok(offset(other)<0,'One spring rebound');
   advance(24);assert.equal(swing.style.transform,'','Settles even if still hovered');
   assert.ok(!canvas.hidden&&hero.hidden);
   for(const [id,index] of previous)if(id!==object)assert.equal(positions.get(id),index);
   assert.equal(scene.getAttribute('aria-valuenow'),'0');
   assert.equal(lastSmall,'assets/'+object+'/default/turn.webp');
   advance(36);
   const first=lastIndex;
   advance(144);
   assert.equal((lastIndex+288-first)%288,144,object+' should reach the opposite face after half a turn');
   const release=lastIndex, count=288;
   ev(other,'pointerleave');assert.ok(!other.hasAttribute('data-turning'));
   advance(36);
   const end=lastIndex, coast=(end+count-release)%count;
   if(object==='hearts')assert.ok(canvas.hidden,'Heart shows the YES poster');
   else{
     assert.ok([4,5].includes(coast),object+' coast '+coast);
     assert.ok(!canvas.hidden);
   }
   assert.ok(!other.hasAttribute('data-turning'));
   advance(60);assert.equal(lastIndex,end);
   assert.equal(cb.size,0,'Idle clocks should stop');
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
      over(link,folder==='01'?81:75,64);advance(hz*.75,hz);
      const a=angle();advance(hz*1.2,hz);assert.equal((angle()+360-a)%360,90);
      advance(hz*3.6,hz);assert.equal(a,angle());
      ev(link,'pointerleave');
      const release=angle();
      advance(hz*.1,hz);const midway=angle();
      advance(hz*.2,hz);const stop=angle();
      assert.ok(midway>release && stop>=midway && stop-midway<=2,'Decelerates forward');
      assert.ok([5,6].includes(stop-release),'Coasts briefly after hover');
      advance(hz,hz);await flush();advance(2,hz);assert.equal(angle(),stop);
      assert.ok(!small.hidden&&!hero.hidden);
      over(scene,folder==='01'?241:216,252);advance(1,hz);
      assert.ok(angle()>=stop && angle()<=stop+1,'Resumes from the held angle');
      ev(scene,'pointerleave');advance(hz,hz);
      ev(scene,'keydown',{key:'Home'});
    }
    assert.ok(small.hidden&&hero.hidden);
 }
 // The release crosses 360° and a quick re-entry keeps the same direction.
 ev(scene,'keydown',{key:'End'});
 over(scene,216,252);advance(2);
 ev(scene,'pointerleave');advance(1);
 const coastAngle=angle();assert.ok(coastAngle<=2);
 over(scene,216,252);advance(4);
 assert.ok(angle()>coastAngle&&angle()<10);
 ev(scene,'pointercancel');advance(16);const held=angle();advance(60);assert.equal(angle(),held);
 ev(scene,'keydown',{key:'Home'});
 // A fast pass launches a spring which outlives the 228 ms coast.
 const body=link.querySelector('.swing');
 ev(link,'pointerenter',{pointerType:'mouse',clientX:375,clientY:64});
 assert.ok(!link.hasAttribute('data-turning'),'A stationary cursor cannot start a turn');
 ev(link,'pointermove',{pointerType:'mouse',clientX:375,clientY:64,movementX:40,movementY:0});
 advance(4);assert.ok(body.style.transform.includes('rotate('));
 ev(link,'pointerleave');advance(60);
 let right;
 for(const hz of [60,120]){
   over(link,148,64);stroke(link,84,64);ev(link,'pointerleave');advance(hz/15,hz);
   assert.ok(body.style.transform.includes('rotate(-'),'Lollipop follows the pass');
   if(right)assert.ok(Math.abs(parseFloat(right)-parseFloat(body.style.transform.split('rotate(')[1]))<.01);
   right=body.style.transform.split('rotate(')[1];
   advance(hz*.25,hz);assert.ok(body.style.transform);
   advance(hz,hz);assert.equal(body.style.transform,'');
 }
 ev(scene,'keydown',{key:'Home'});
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
 mode=true;ev(link,'focus');advance(12);assert.ok(angle()>0);mode=false;ev(link,'blur');advance(2);over(link,75,64);advance(22);assert.ok(angle()>0);
 visible=false;ev(d,'visibilitychange');const stopped=angle();advance(6);assert.equal(angle(),stopped);visible=true;ev(d,'visibilitychange');
 reduce.matches=true;ev(reduce,'change');
 for(const a of links){
   over(a,0,64);stroke(a,79,64);advance(30);assert.equal(angle(),0);
   assert.ok(!a.hasAttribute('data-turning')&&!a.querySelector('.swing').style.transform);
   assert.ok(a.querySelector('canvas').hidden);ev(a,'pointerleave');
 }
 $('[data-angle="180"]').click();assert.equal(angle(),180);
 key('1','Digit1');ev(win,'hashchange');await flush();assert.equal(selected(),'01');
 key('5','Digit5');ev(win,'hashchange');await flush();assert.equal(color(),'rose');
 await choose('bad');assert.equal(color(),settings.color);assert.equal($('.lollipops').getAttribute('href'),'https://jewelry-in-august.com/collections/lollipops.html');
 console.log(one?'Portable HTML':'Separated sources','9 variants + switching, hash, keyboard, 60 and 120 Hz, speed and phase continuity, race, direct contact, neighbour isolation, label fades, release and resume, drag, hidden, reduced, touch OK',drawCount);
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
  for(const name of ['hearts','beads','echo'])await run(false,name);
  await require('./workshop-test.cjs')();
})().catch(err=>{console.error(err);process.exitCode=1});
