import { PerspectiveCamera, WebGLRenderer, MathUtils } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { metalMaterial, updateMetal } from './metal.js';
import { glassMaterial, updateGlass } from './glass.js';

function camera(id, nav) {
  const aspect=nav?104/128:6/7;
  const cam=new PerspectiveCamera(35,aspect,.5,200);
  cam.filmGauge=36;
  cam.setFocalLength(85);
  const focal=85/36;
  let d,pitch=0;
  if(id==='hearts')d=6*focal/(nav?.412:.401);
  if(id==='beads')d=11.7*Math.hypot(1,focal/(aspect*.46));
  if(id==='beads-pair')d=87;
  if(id==='beads-tube')d=32*focal/aspect;
  if(id==='echo-phase2'){
    d=29.5*focal;
    pitch=-.092;
  }
  if(id==='lollipops'){
    pitch=MathUtils.degToRad(2.8);
    d=6*Math.hypot(1,focal/(aspect*(nav?92.4/208:.45)));
  }
  if(id==='echo'){
    const scale=nav?.878:.862;
    d=10*focal/(aspect*scale);
    pitch=.056;
    // Shift the film gate while preserving the original optical axis.
    const shift=.355-aspect*scale*22/500;
    cam.setViewOffset(aspect,1,0,-shift,aspect,1);
  }
  cam.position.set(0,d*Math.sin(pitch),d*Math.cos(pitch));
  cam.lookAt(0,0,0);
  return cam;
}

function renderer(canvas,w,h){
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!context)throw Error('WebGL 2 недоступен');
  const gpu=new WebGLRenderer({canvas,context,alpha:true,antialias:true});
  gpu.setSize(w,h,false);
  gpu.setClearColor(0,0);
  return gpu;
}

async function model(id,loader,thumbnails){
  const bytes=window.menuModels?.[id];
  const {scene}=bytes
    ?await loader.parseAsync(Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)).buffer,'')
    :await loader.loadAsync((thumbnails?'models/nav/':'models/')+id+'.glb');
  const parts=[];
  scene.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const name=mesh.material.name;
    mesh.material.dispose();
    mesh.material=name==='Glass'?glassMaterial():metalMaterial(name,!!mesh.geometry.attributes._groove);
    parts.push({name,mesh});
  });
  if(id==='beads-tube')scene.rotation.set(0,.18,-.062,'ZYX');
  return {scene,parts,small:camera(id,true),big:camera(id,false)};
}

function poseModel(m,key,deg,draft,dark){
  const angle=MathUtils.degToRad(deg);
  if(key!=='beads-tube')m.scene.rotation[key==='hearts'?'x':'y']=angle;
  for(const {mesh,name} of m.parts){
    mesh.material.uniforms.darkStudio.value=dark;
    if(name==='Glass')updateGlass(mesh.material,draft,angle);
    else {
      updateMetal(mesh.material,draft);
      // The chain passes through the hollow rotating sleeve.
      if(key==='beads-tube'&&name.startsWith('Tube'))mesh.rotation.x=angle;
      if(name==='SilverPin'){
        const radius=draft.model.shaft/13;
        mesh.scale.set(radius,1,radius);
        mesh.position.y=(draft.model.depth-68.5)*.06;
      }
    }
  }
}

export async function makeRenderer(ids,hero,selected,{base='',onLost,shapes={},thumbnails=false}={}){
  // One small surface shared by the four thumbnails. The large view draws
  // directly to its visible GL canvas and never needs a GPU-to-CPU readback.
  const compact=matchMedia('(pointer:coarse), (max-width:740px)').matches;
  const rail=renderer(document.createElement('canvas'),compact?156:208,compact?192:256);
  const loader=new GLTFLoader().setPath(base);
  const models=new Map(),pending=new Map();
  async function load(id){
    if(models.has(id))return;
    if(!pending.has(id)){
      const task=model(id,loader,thumbnails).then(async m=>{
        await rail.compileAsync(m.scene,m.small);
        models.set(id,m);
      }).finally(()=>pending.delete(id));
      pending.set(id,task);
    }
    await pending.get(id);
  }
  const detail=hero?renderer(hero,576,672):null;
  // Lower only the moving preview's resolution if consecutive frames miss
  // the budget. The final still always gets the full drawing buffer.
  const tiers=compact?[72,60,48]:[96,80,64,48];
  let tier=0,last=0,elapsed=0,samples=0,smooth=0;
  function fitPreview(moving){
    const now=performance.now(),dt=now-last;
    if(!moving||!last||dt>100){
      samples=elapsed=smooth=0;
    }else{
      elapsed+=dt;
      if(++samples===12){
        if(elapsed>234){
          tier=Math.min(tier+1,tiers.length-1);
          smooth=0;
        }else if(elapsed<209&&++smooth>=10){
          tier=Math.max(0,tier-1);
          smooth=0;
        }
        samples=elapsed=0;
      }
    }
    last=moving?now:0;
    const unit=moving?tiers[tier]:96;
    if(hero.width!==6*unit)detail.setSize(6*unit,7*unit,false);
  }
  let failed=false;
  const stem=selected==='lollipops'?document.createElement('canvas'):null;
  if(stem){
    stem.className='extension';stem.width=576;stem.height=1;
    stem.setAttribute('aria-hidden','true');
    hero.parentNode.append(stem);
  }
  let lastStem;
  for(const gpu of [rail,detail].filter(Boolean)){
    gpu.domElement.addEventListener('webglcontextlost',event=>{
      event.preventDefault();
      failed=true;
      if(onLost){onLost();return}
      document.querySelector('.notice').textContent='Связь с WebGL потеряна. Переключитесь на WebP.';
    });
    gpu.domElement.addEventListener('webglcontextrestored',()=>location.reload());
  }
  function draw(key,deg,draft,ctx,moving,dark=false){
    if(failed)return false;
    const shape=shapes[key]||key;
    const m=models.get(shape);
    if(!m)return false;
    poseModel(m,shape,deg,draft,dark);
    rail.render(m.scene,m.small);
    ctx.globalCompositeOperation='copy';
    ctx.drawImage(rail.domElement,0,0,ctx.canvas.width,ctx.canvas.height);
    if(detail&&key===selected){
      fitPreview(moving);
      detail.render(m.scene,m.big);
      if(stem){
        const reference=draft.model.shaft+','+draft.light.lightX+','+draft.light.power+','+draft.material.frost;
        if(lastStem!==reference){
          const ctx=stem.getContext('2d');
          ctx.globalCompositeOperation='copy';
          ctx.drawImage(hero,0,hero.height-1,hero.width,1,0,0,stem.width,1);
          lastStem=reference;
        }
      }
    }
    return true;
  }
  await Promise.all(ids.map(id=>load(shapes[id]||id)));
  if(detail){
    const main=models.get(shapes[selected]||selected);
    await detail.compileAsync(main.scene,main.big);
  }
  draw.load=load;
  return draw;
}
