/* One clock for both the live navigation and its enlarged inspection view. */
(() => {
  const find = (selector) => document.querySelector(selector);
  const items = (selector) => [...document.querySelectorAll(selector)];
  const rail = find('.collections');

  const studio = window.menuStudio;
  const collection = window.menuCollection;
  const hasDetail = !!find('.scene');
  // Both renderers share the same pointer paths, clock, framing and controls.
  const experiment = window.menuExperiment;
  const live = experiment?.render;
  const objects = window.avgvstMenu;
  const selected = studio?.id || 'lollipops';
  const target = find('[data-object="'+selected+'"]');
  function position(node, framing) {
    const {x,y,scale,tilt} = framing;
    node.style.setProperty('--move-x', x + '%');
    node.style.setProperty('--move-y', y + '%');
    node.style.setProperty('--scale', scale / 100);
    node.style.setProperty('--tilt', tilt + 'deg');
  }
  if (rail.scrollWidth>rail.clientWidth)
    rail.scrollLeft=target.offsetLeft+(target.offsetWidth-rail.clientWidth)/2;
  for(const el of items('.rail [data-object]')) {
    const config = objects[el.dataset.object];
    if(!config) continue;
    const art=el.querySelector('.art');
    position(art,config.framing);
    if(config.motion) bindTurn(el,config,hasDetail&&el===target);
    else if(studio&&el===target) studio.apply=draft=>position(art,draft.framing);
  }

  collection?.connect();

  // Closed-form damped spring. Time is measured in fractions of the chosen
  // duration. Carry both position and velocity across new pointer impulses.
  function spring(x,v,t,decay,frequency) {
    const envelope=Math.exp(-decay*t), cos=Math.cos(frequency*t), sin=Math.sin(frequency*t);
    const b=(v+decay*x)/frequency;
    const value=envelope*(x*cos+b*sin);
    return [value,envelope*frequency*(b*cos-x*sin)-decay*value];
  }

  // Each object owns its angle, frame cache and hover clock. Only the inspected
  // object is connected to a macro view in the editor and comparison page.
  function bindTurn(link,settings,inspect){
  const key=link.dataset.object;
  const legacy=key==='lollipops';
  const flip=key==='hearts';
  const repeats=settings.repeats||1;
  const phase=degrees=>degrees*repeats%360/360;
  const motionSettings={...settings.motion};
  link.style.setProperty('--title-fade',motionSettings.fade+'ms');
  const art=link.querySelector('.art');
  if(!art.querySelector('canvas')){
    const canvas=document.createElement('canvas');
    canvas.width=208;canvas.height=256;canvas.hidden=true;
    art.replaceChildren(document.createElement('img'),canvas);
    art.classList.add('turntable');
  }
  const icon=art.querySelector('img');
  const small=art.querySelector('canvas');
  const navCtx=small.getContext('2d');
  const scene = find('.scene');
  const poster = find('.scene img');
  const large = find('.scene canvas');
  const mainCtx = inspect && !live && large.getContext('2d');
  if(inspect){
    scene.dataset.object=key;
    find('.versions').hidden=!legacy;
    find('.colors').hidden=!settings.color;
  }
  const versions = items('[data-key]');
  const colors = items('[data-color]');
  const presets = items('[data-angle]');
  const status = find('.status');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const play = find('.play');
  const speed = find('.speed');
  const names = {
    default: studio?.names[key],
    '01': 'Подвеска целиком',
    '02': 'Серебро с гравировкой',
    '03': 'Белое стекло',
    '04': 'Цитрин',
    'white': 'Белое стекло',
    'yellow': 'Жёлтое стекло',
    'amber': 'Янтарное стекло',
    'rose': 'Розовое стекло',
    'mint': 'Зелёное стекло'
  };
  const assets = window.menuAssets || {};
  const src = (file) => assets[file] || (studio ? '../' : '') + file;
  const norm = a => ((a % 360) + 360) % 360;
  const turn = (target, from) => norm(target - from + 180) - 180;
  const current = (group, selected) => group.forEach(el => {
    if (selected(el)) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  });
  const defaultColor = settings.color || "default";
  let active, lastColor = defaultColor, choice = 0;
  let mode = 'idle', pointer = false, inspecting = false, focus = false, dragging = null;
  let angle = motionSettings.start, period = motionSettings.period*1000, velocity = 0, motion = null, frame = 0, previous = 0;
  let tickOnLoad = false, due = 0, dragPending = false, fast = false, ambient = false;

  function image(url) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src(url);
    return img;
  }
  const ready = img => img && img.complete && img.naturalWidth > 0;
  const loaded = img => new Promise((resolve, reject) => {
    if (ready(img)) {resolve();return}
    img.onload = resolve;
    img.onerror = reject;
  });

  function select() {
    const token = inspect ? location.hash.slice(1).toLowerCase() : '';
    const requested = collection && legacy ? collection.variant() :
        !experiment && legacy && /^0[1-4]$/.test(token) ? token :
        (settings.color && colors.find(el => el.hash === '#' + token)?.dataset.color) || defaultColor;
    const serial = ++choice;
    if (requested === active?.name) return;
    const id = requested.startsWith('0') ? requested : '05';
    const folder = 'assets/' + key + '/' + requested + '/';
    const next = {
      name: requested, id, folder,
      cols: repeats>1 ? 6 : id < '04' ? 12 : 18,
      total: repeats>1 ? 24 : id < '04' ? 144 : 288,
      sheets: settings.sheets || (id === '03' ? 2 : id === '04' ? 3 : 4),
      cache: new Map(),
      icon: collection && id==='05' && !rail.hasAttribute('data-fallback') ? null : image(folder + 'icon.png'),
      poster: inspect && !live ? image(folder + 'poster.webp') : null
    };
    // A live GLB needs neither the PNG nor its load event to start.
    if(!next.icon){
      active=next;
      if(legacy)link.dataset.version=id;
      draw();
      return;
    }
    // Never let a slower, superseded request replace a later selection.
    Promise.all([loaded(next.icon), next.poster && loaded(next.poster)]).then(() => {
      if (serial !== choice) return;
      active = next;
      icon.src = next.icon.src;
      experiment?.ready.add(key);
      experiment?.loaded();
      if(!inspect){
        if(legacy)link.dataset.version=id;
        draw();return;
      }
      if (id === '05') lastColor = requested;
      versions.at(-1)?.setAttribute('href', '#05-' + lastColor);
      current(versions, el => el.dataset.key === id);
      current(colors, el => el.dataset.color === requested);
      link.dataset.version = scene.dataset.version = id;
      const framing = studio?.draft?.motion ? studio.draft.framing : settings.framing;
      position(scene,framing);
      position(link.querySelector('.art'),id==='05'?framing:{x:0,y:0,scale:100,tilt:0});
      studio?.selected?.(id,requested);
      if(next.poster)poster.src = next.poster.src;
      poster.alt = names[requested] || key;
      status.textContent = poster.alt;
      if(!studio)document.title = 'AVGVST — Меню · ' + id + ' ' + poster.alt;
      large.hidden = small.hidden = true;
      poster.hidden = icon.hidden = false;
      if (mode === 'jump') rest();
      draw();
      if (!live && !reduce.matches && !navigator.connection?.saveData) {
        sheet('turn');
        sheet(Math.floor(phase(angle) * next.sheets) % next.sheets);
      }
    }).catch(() => {
      if (inspect && serial === choice) status.textContent = 'Не удалось загрузить этот вариант.';
    });
  }

  function sheet(key) {
    const set = active;
    if (!set) return null;
    if (!set.cache.has(key)) {
      const img = image(set.folder + key + '.webp');
      // Each detail sheet decodes to ~37 MB. Retain the current sheet
      // and its neighbours, plus the much smaller navigation atlas.
      if (key !== 'turn' && set.cache.size >= 4) {
        const oldest=[...set.cache.keys()].find(id=>id!=='turn');
        const evicted=set.cache.get(oldest);
        evicted.onload=evicted.onerror=null;
        set.cache.delete(oldest);
      }
      set.cache.set(key, img);
      img.onload = () => {
        if (set !== active || tickOnLoad) return;
        tickOnLoad = true;
        requestAnimationFrame(() => {tickOnLoad = false;draw()});
      };
      img.onerror = () => {
        if (set !== active) return;
        if(inspect)status.textContent = 'Не удалось загрузить поворот. Доступен первый ракурс.';
        rest();angle = 0;draw();
      };
    }
    const result = set.cache.get(key);
    if (key !== 'turn') {
      set.cache.delete(key);
      set.cache.set(key,result);
    }
    return ready(result) ? result : null;
  }
  function draw() {
    const deg = Math.round(angle) % 360;
    if(inspect){
      studio?.angleChanged?.(deg);
      scene.setAttribute('aria-valuenow', String(deg));
      scene.setAttribute('aria-valuetext', deg + '°');
      for (const b of presets) b.setAttribute('aria-pressed', Number(b.dataset.angle) === deg);
    }
    // Wait for WebGL before requesting a large fallback atlas.
    if(collection && active?.id==='05' && !collection.render && !rail.hasAttribute('data-fallback'))return;
    if(collection?.render && active?.id==='05' && navCtx){
      if(collection.render(key,angle,navCtx,active.name)){
        if(small.hidden){icon.hidden=true;small.hidden=false}
        return;
      }
    }
    if(collection && active && !active.icon && rail.hasAttribute('data-fallback')){
      icon.src=src(active.folder+'icon.png');
      active.icon=icon;
    }
    if(live && active && navCtx){
      if(!live(key,angle,navCtx,active.name,mode!=='idle'||!!dragging||experiment.running))return;
      icon.hidden=true;small.hidden=false;
      if(inspect){large.hidden=false;poster.hidden=true}
      experiment.painted(key);
      return;
    }
    if (!active || !navCtx || (inspect && !mainCtx) || (!angle && mode === 'idle')) {
      small.hidden = true;icon.hidden = false;
      if(inspect){large.hidden=true;poster.hidden=false}
      return;
    }
    const index = Math.round(phase(angle) * active.total) % active.total;
    const atlas = sheet('turn');
    if (atlas) {
      const w = small.width, h = small.height, col = active.cols;
      navCtx.clearRect(0,0,w,h);
      navCtx.drawImage(atlas, index % col * w, Math.floor(index / col) * h, w,h, 0,0,w,h);
      icon.hidden = true;small.hidden = false;
    }
    if(!inspect){
      if(atlas)experiment?.painted(key);
      return;
    }
    const n = active.sheets * 24, exact = phase(angle)*n;
    // At rest use one photographic frame. Blending leaves a double engraving.
    const pos = (mode==='idle' && !experiment?.running) || flip || key==='beads' ? Math.round(exact)%n : exact;
    const first = Math.floor(pos), second = (first+1)%n;
    const currentSheet = Math.floor(first/24), strip = sheet(currentSheet);
    const travel = experiment?.running || mode === 'spin' || mode === 'hover' || mode === 'coast';
    if (travel && first % 24 >= 10) sheet((currentSheet+1) % active.sheets);
    if (!strip) return;
    const w=large.width,h=large.height;
    const paint = (source,i) => mainCtx.drawImage(source,(i%4)*w,Math.floor(i%24/4)*h,w,h,0,0,w,h);
    paint(strip,first);
    if (pos > first) {
      const following = sheet(Math.floor(second/24));
      if (following) {
        mainCtx.globalAlpha = pos-first;
        paint(following,second);
        mainCtx.globalAlpha = 1;
      }
    }
    poster.hidden = true;large.hidden = false;
    if(atlas)experiment?.painted(key);
  }
  const iconBody=link.querySelector('.swing');
  const detailBody=inspect && scene.querySelector('.swing');
  let swing=null;
  let room=1,outward=1;
  function fitToRail(box){
    // Leave room for the sweep without shifting any link or scaling its image.
    room=Math.max(.31,Math.min(1,(box.width-78)/72));
    if(key!=='echo'&&!flip)return;
    const cx=box.left+box.width*.5;
    const margin=flip?cx:window.innerWidth-cx;
    const scale=box.width<120?parseFloat(getComputedStyle(art).scale)||1:1;
    const halfWidth=(flip?35:46)*scale;
    outward=Math.min(1,Math.max(0,margin-halfWidth-1)/35);
  }

  function pose(body,x,y,roll,large){
    // Leave room inside the 128 px crop. The two stems pivot at opposite ends.
    const pinned=legacy||key==='echo';
    const tilt=roll*(key==='echo'?-9:legacy?10:7);
    const across=large ? x*(pinned?3.4:5.6)+'%' : x*(pinned?17:31)+'px';
    const lift=key==='echo' ? -Math.abs(roll)*1.5+Math.min(0,y)*7 :
      y*(flip?7:legacy?8:13);
    body.style.transform='translate('+across+','+lift+'%) rotate('+tilt+'deg)';
  }
  function stopSwing(){
    swing=null;
    iconBody.style.removeProperty('transform');
    if(inspect)detailBody.style.removeProperty('transform');
  }
  function integrate(now){
    const dt=(now-swing.time)/motionSettings.settle;
    if(dt<=0)return;
    swing.time=now;
    swing.x=spring(...swing.x,dt,6.6,9.8);
    swing.y=spring(...swing.y,dt,6.6,9.8);
    // The tilt trails the centre of mass slightly, even on a reversal.
    swing.roll=spring(...swing.roll,dt,6.1,6.7);
  }
  function swingAt(now){
    if(!swing)return;
    const {settle,pull}=motionSettings;
    if(now-swing.last>=settle||!pull){stopSwing();return}
    integrate(now);
    const amplitude=axis=>Math.tanh(axis[0])*pull/100;
    const x=amplitude(swing.x),y=amplitude(swing.y),roll=amplitude(swing.roll);
    const fit=v=>v*((flip&&v<0)||(key==='echo'&&v>0)?Math.min(room,outward):room);
    pose(iconBody,fit(x),y,fit(roll),false);
    if(inspect)pose(detailBody,x*.68,y*.68,roll*.65,true);
  }

  // The entire cell owns hover, including transparent pixels and the ring opening.
  function bindSweep(surface,detail){
    let point=null,box=null;
    const enabled=e=>active&&e.pointerType!=='touch'&&!e.buttons&&!dragging&&!reduce.matches&&!document.hidden&&!experiment?.running;
    function enter(e){
      if(!enabled(e))return;
      box=surface.getBoundingClientRect();
      fitToRail(detail?link.getBoundingClientRect():box);
      if(detail)inspecting=true;else pointer=true;
      sync();
    }
    function move(e){
      if(!enabled(e)){point=null;return}
      if(!box||!(detail?inspecting:pointer))enter(e);
      if(!motionSettings.pull||!box.width||!box.height)return;
      const x=e.clientX,y=e.clientY;
      let dx=point?x-point.x:e.movementX||0,dy=point?y-point.y:e.movementY||0;
      if(!point){
        const fraction=Math.min(1,32/(Math.hypot(dx,dy)||1));
        dx*=fraction;dy*=fraction;
      }
      point={x,y};
      if(!dx&&!dy)return;
      const u=(x-.5*dx-box.left)/box.width-.5,v=(y-.5*dy-box.top)/box.height-.5;
      const contact=1/(1+(u*u+v*v)*(200/motionSettings.spread)**2);
      const now=performance.now();
      if(swing)integrate(now);
      else swing={x:[0,0],y:[0,0],roll:[0,0],time:now};
      swing.last=now;
      const gain=contact*(detail ? .11 : .38);
      const add=(axis,delta)=>{axis[1]=Math.max(-32,Math.min(32,axis[1]+delta*gain))};
      add(swing.x,dx);add(swing.y,dy);add(swing.roll,dx*.65);
      if(!frame)frame=requestAnimationFrame(tick);
    }
    // In the editor a newly loaded object may appear under a parked cursor.
    if(collection)surface.addEventListener('pointerenter',enter,{passive:true});
    surface.addEventListener('pointermove',move,{passive:true});
    for(const event of ['pointerleave','pointercancel','pointerdown']){
      surface.addEventListener(event,()=>{point=box=null});
    }
  }
  bindSweep(link,false);
  if(inspect){
    bindSweep(scene,true);
    scene.addEventListener('pointerdown',stopSwing);
  }

  function title(){
    const moving=pointer||inspecting||(flip&&(mode==='spin'||dragging));
    link.toggleAttribute('data-turning',!!moving&&!reduce.matches);
  }
  function start(next) {
    if (frame) cancelAnimationFrame(frame);
    mode = next;previous = performance.now();due=0;
    title();
    const playing = mode === 'spin';
    collection?.playingChanged(key,playing);
    if(inspect){
      studio?.playingChanged?.(playing);
      play.setAttribute('aria-pressed',String(playing));
      play.querySelector('span').textContent = playing ? 'Пауза' : 'Вращать';
    }
    frame = (next === 'idle' && !swing) || document.hidden ? 0 : requestAnimationFrame(tick);
  }
  function rest() {
    velocity = 0;motion = null;
    start('idle');
  }
  function tick(now) {
    frame = 0;
    if (document.hidden) return;
    if(live||collection){
      const step=1000/60;
      if(now+.8<due){frame=requestAnimationFrame(tick);return}
      due=due&&now-due<step?due+step:now+step;
    }
    if(dragPending){dragPending=false;draw()}
    swingAt(now);
    if (mode === 'idle') {
      if(swing)frame=requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(50, Math.max(0, now-previous));
    previous = now;
    if (mode === 'hover' || mode === 'spin' || mode === 'ambient') {
      const target = 360/period/(mode==='ambient'?3:1);
      const tau = mode === 'spin' ? 0 : motionSettings.inertia;
      // Integrate the ramp over dt so 60 Hz and 120 Hz reach the same phase.
      const speed = tau ? target+(velocity-target)*Math.exp(-dt/tau) : target;
      angle = norm(angle + target*dt + (velocity-speed)*tau);
      velocity = speed;
    } else {
      const {from,ms,time} = motion;
      const t = Math.min(1,Math.max(0,(now-time)/ms)),q=1-t;
      if (mode === 'front') {
        // Shortest arc to YES. Keep the release velocity, cross zero once,
        // then let the small rebound settle exactly on the front poster.
        const [offset,speed]=spring(from,motion.speed,t,6.9,7.6);
        angle=t===1 ? 0 : norm(offset);
        velocity=speed/ms;
      } else if (mode === 'coast') {
        // v(t)=v0*(1-t)^2. The sign never flips, even across 360°.
        velocity = motion.speed*q*q;
        angle = norm(from+motion.speed*ms*(1-q*q*q)/3);
      } else {
        angle = t===1 ? motion.to : norm(from+motion.delta*t*t*(3-2*t));
      }
      if (t >= 1) {rest();draw();if(ambient)sync();return}
    }
    draw();
    frame = requestAnimationFrame(tick);
  }
  function goto(target) {
    const delta=turn(target,angle);
    if (reduce.matches || Math.abs(delta)<.3) {angle=target;rest();draw();if(ambient)sync();return}
    velocity=0;
    motion={from:angle,delta,to:target,ms:190+Math.abs(delta)*1.55,time:performance.now()};
    start('jump');
  }
  function coast() {
    const ms=Math.min(450,motionSettings.inertia*4);
    if (!ms || !velocity || reduce.matches || document.hidden) {rest();draw();return}
    motion={from:angle,speed:velocity,ms,time:performance.now()};
    start('coast');
  }
  function front(){
    if(reduce.matches||document.hidden||(!angle&&!velocity)){rest();angle=0;draw();return}
    const ms=motionSettings.returnMs;
    motion={from:-turn(0,angle),speed:velocity*ms,ms,time:performance.now()};
    start('front');
  }
  function sync() {
    title();
    if (dragging || mode==='spin') return;
    if ((pointer || inspecting || focus) && !reduce.matches && !document.hidden) {
      if(mode==='front')velocity=0;
      if (mode!=='hover') start('hover');
    } else if (ambient && !reduce.matches && !document.hidden) {
      if(mode!=='ambient')start('ambient');
    } else if (mode==='ambient')rest();
    else if (mode==='hover') {if(flip)front();else coast()}
  }
  const leave=()=>{pointer=false;sync()};
  link.addEventListener('pointerleave',leave);
  link.addEventListener('pointercancel',leave);
  link.addEventListener('focus',()=>{focus=link.matches(':focus-visible');sync()});
  link.addEventListener('blur',()=>{focus=false;sync()});
  reduce.addEventListener('change',()=>{stopSwing();rest();angle=motionSettings.start;draw();sync()});
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) {pointer=inspecting=false;stopSwing();rest();draw()}
    else sync();
  });
  // Only the comparison page can request a synchronized measurement.
  experiment?.register(key,{
    angle:()=>angle,
    stop(){pointer=inspecting=focus=false;stopSwing();rest()},
    seek(degrees){angle=norm(degrees);draw()},
    redraw:draw
  });
  const toggle=()=>{if(mode==='spin'){rest();draw();if(ambient)sync()}else start('spin')};
  function apply(draft){
    position(art,draft.framing);
    if(inspect)position(scene,draft.framing);
    if(!draft.motion)return;
    const changeStart=motionSettings.start!==draft.motion.start;
    Object.assign(motionSettings,draft.motion);
    if(!motionSettings.pull)stopSwing();
    displayPeriod();
    if(changeStart){rest();angle=draft.motion.start;draw();if(ambient)sync()}
  }
  const controls={
    ambient(on){
      ambient=on;
      sync();
    },
    rotate(on){if(on!==(mode==='spin'))toggle()},
    goto,
    setFast(on){fast=on;displayPeriod()},
    apply
  };
  if(collection)collection.drivers.set(key,{...controls,redraw:draw,select});
  if(!inspect){select();return}
  play.addEventListener('click',toggle);
  function displayPeriod(){
    period=motionSettings.period*(fast?500:1000);
    if(!inspect)return;
    const text=String(period/1000).replace('.',',');
    speed.textContent=text+' с';
    speed.setAttribute('aria-label','Оборот за '+text+' секунды. Изменить скорость');
  }
  displayPeriod();
  speed.addEventListener('click',()=>{
    fast=!fast;
    displayPeriod();
  });
  for (const preset of presets) preset.addEventListener('click',()=>goto(Number(preset.dataset.angle)));
  function leaveScene(){
    const afterDrag=flip&&inspecting&&mode==='idle'&&!dragging&&!reduce.matches;
    inspecting=false;sync();
    if(afterDrag&&mode==='idle'&&angle)front();
  }
  scene.addEventListener('pointerleave',leaveScene);
  scene.addEventListener('pointercancel',leaveScene);
  scene.addEventListener('pointerdown',e=>{
    if (!e.isPrimary || e.button!==0) return;
    rest();scene.setPointerCapture(e.pointerId);
    dragging={id:e.pointerId,x:e.clientX,y:e.clientY,from:angle};
    title();
  });
  scene.addEventListener('pointermove',e=>{
    if (!dragging || e.pointerId!==dragging.id) return;
    const dx=e.clientX-dragging.x,dy=e.clientY-dragging.y;
    if(flip&&dragging.vertical===undefined){
      if(Math.max(Math.abs(dx),Math.abs(dy))<4)return;
      dragging.vertical=Math.abs(dy)>Math.abs(dx);
    }
    angle=norm(dragging.from+(dragging.vertical?dy/scene.clientHeight:dx/scene.clientWidth)*360);
    if(!live){draw();return}
    dragPending=true;
    if(!frame)frame=requestAnimationFrame(tick);
  });
  scene.addEventListener('lostpointercapture',()=>{
    dragging=null;dragPending=false;title();
    if(live&&mode==='idle')draw();
  });
  scene.addEventListener('keydown',e=>{
    const a=({ArrowLeft:angle-10,ArrowDown:angle-10,ArrowRight:angle+10,ArrowUp:angle+10,
      PageDown:angle-90,PageUp:angle+90,Home:0,End:359})[e.key];
    if (a===undefined) return;
    e.preventDefault();rest();angle=norm(a);draw();
  });
  window.addEventListener('keydown',e=>{
    if (experiment?.running || e.target.closest?.('.dialkit-root, .dialkit-version-overlay, input, select, textarea, [contenteditable]')) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || e.defaultPrevented) return;
    if (!experiment && legacy && /^[1-5]$/.test(e.key)) location.hash=versions[Number(e.key)-1].hash;
    if (e.code==='Space' && !e.target.closest?.('button,a,input,select,textarea')) {
      e.preventDefault();toggle();
    }
  });
  window.addEventListener('hashchange',select);
  if(studio)Object.assign(studio,controls);
  select();
  }
})();
