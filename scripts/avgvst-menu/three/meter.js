// Count complete draws, not just animation callbacks. A WebP atlas still
// decoding must not count as a new frame. This measures delivery to canvas,
// not hardware scan-out. Keep the clock stopped when the page is idle.
export function meter(ids,model,engine,render){
  const button=document.querySelector('.measure');
  const rate=document.querySelector('.fps');
  const timing=document.querySelector('.timing');
  const scores=document.querySelector('.scores');
  const note=document.querySelector('.notice');
  const drivers=new Map(), ready=new Set(), painted=new Set();
  const inert=[...document.querySelectorAll('.rail,.scene,footer')];
  let prev=0,live=[],start=null,results=[],originals,request=0,running=false;
  let lastPose=-1,lastLive=-1,liveID=model;
  const store='avgvst-perf-v3-'+model;
  const pose=degrees=>engine==='three'?degrees:Math.round(degrees*288/360)%288;
  const data=()=>{
    try{return JSON.parse(sessionStorage.getItem(store))||{}}catch{return {}}
  };
  function print(stats){
    scores.replaceChildren();
    for(const id of ['three','webp']){
      const r=stats[id];
      if(!r)continue;
      const line=document.createElement('div');
      line.textContent=(id==='three'?'Three.js':'WebP')+'  '+r.fps+' FPS · p95 '+r.p95+' мс';
      line.title='Самая долгая пауза '+r.max+' мс. Первая отрисовка через '+r.first+' мс.';
      scores.append(line);
    }
  }
  print(data());
  function sample(t){
    if(!live.length||t-live.at(-1)>200){live=[];prev=t}
    live.push(t);
    if(t-prev<400||live.length<2)return;
    const ms=(t-live[0])/(live.length-1);
    rate.textContent=Math.round(1000/ms)+' FPS';
    timing.textContent=ms.toFixed(1)+' мс';
    prev=t;live=[t];
  }
  function finish(cancelled){
    cancelAnimationFrame(request);
    if(!cancelled){
      const times=results.map((t,i)=>t-(i?results[i-1]:start)).sort((a,b)=>a-b);
      if(times.length){
        const fps=1000*times.length/(performance.now()-start);
        const stats=data();
        stats[engine]={fps:+fps.toFixed(1),p95:Math.round(times[Math.ceil(times.length*.95)-1]),max:Math.round(times.at(-1)),first:Math.round(results[0]-start)};
        try{sessionStorage.setItem(store,JSON.stringify(stats))}catch{/* private mode */}
        print(stats);
        rate.textContent=Math.round(fps)+' FPS';
        timing.textContent='первая отрисовка '+stats[engine].first+' мс';
      }else note.textContent='За время замера не загрузились все четыре объекта.';
    }
    running=false;
    for(const [id,driver] of drivers)driver.seek(originals.get(id));
    for(const el of inert)el.inert=false;
    const panel=document.querySelector('.dialkit-root');if(panel)panel.inert=false;
    start=null;live=[];
    button.textContent='Замерить FPS';
    document.body.classList.remove('measuring');
  }
  function step(now){
    const progress=(now-start)/4800;
    if(progress>=1){finish(false);return}
    if(progress<=0){request=requestAnimationFrame(step);return}
    const next=pose(360*progress);
    painted.clear();
    for(const driver of drivers.values())driver.seek(360*progress);
    if(painted.size===ids.length && next!==lastPose){
      lastPose=next;
      const t=performance.now();
      results.push(t);
      sample(t);
    }
    request=requestAnimationFrame(step);
  }
  button.addEventListener('click',()=>{
    if(running){finish(true);return}
    running=true;prev=0;live=[];results=[];lastPose=0;
    originals=new Map();
    for(const [id,driver] of drivers){originals.set(id,driver.angle());driver.stop()}
    for(const el of inert)el.inert=true;
    const panel=document.querySelector('.dialkit-root');if(panel)panel.inert=true;
    button.textContent='Остановить замер';
    document.body.classList.add('measuring');
    note.textContent='';
    start=performance.now();
    request=requestAnimationFrame(step);
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&running)finish(true);
  });
  return {render,ready,register:(key,driver)=>drivers.set(key,driver),
    redraw:()=>drivers.get(model)?.redraw(),
    get running(){return running},
    painted(key){
      if(running)painted.add(key);
      else if(!start){
        if(key!==liveID){
          if(live.length&&performance.now()-live.at(-1)<140)return;
          liveID=key;live=[];lastLive=-1;
        }
        const angle=drivers.get(key).angle();
        const next=pose(angle);
        if(next!==lastLive){sample(performance.now());lastLive=next}
      }
    },
    loaded(){
      if(ready.size===ids.length){
        button.disabled=false;
        if(!note.hasAttribute('data-error'))note.textContent='';
      }
    }};
}
