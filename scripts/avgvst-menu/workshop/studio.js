(() => {
  const ui=window.menuStudio;
  const $=s=>document.querySelector(s);
  const panel=$('.studio-panel'),save=$('#save-object'),reset=$('#reset-object'),output=$('#result');
  const controls=$('#controls'), looks=$('#looks'),pick=$('#look'),form=$('#preset-form');
  const hero=$('.scene'), view=$('.view'), object=$('[data-object="'+ui.id+'"]');
  const art=object.querySelector('.art');
  const isGlass=!!ui.settings.motion;
  const hasPresets=!!ui.settings.material && !!ui.settings.light;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const draft=ui.draft=structuredClone(ui.settings);
  const sliders=[];
  let saving=false,archive=false,still,angle=draft.motion?.start||0;
  let activeImage='',wanted='',busy=false,timer,frameURL;
  const live=[hero,art].map(el=>{
    const img=new Image();
    img.className='live-frame';img.hidden=true;img.alt='';
    el.append(img);return img;
  });
  const dirty=()=>!equal(draft,ui.settings);
  function notify(message,error=false){
    output.textContent=message;
    output.toggleAttribute('data-error',error);
  }
  async function post(action,data){
    const res=await fetch(action,{method:'POST',headers:{'Content-Type':'application/json','X-Avgvst-Studio':ui.token},body:JSON.stringify(data)});
    if(!res.ok)throw Error((await res.json()).error);
    return action==='preview'?res.blob():res.json();
  }

  $('main').append(panel);
  $('header').insertAdjacentHTML('beforeend','<span class="studio-heading">Мастерская</span><a href="../" class="back-to-menu">← К меню</a><button type="button" class="show-panel" aria-expanded="true">Скрыть настройки</button>');
  const collapse=$('.show-panel');
  collapse.onclick=()=>{
    const shut=document.body.classList.toggle('collapsed');
    collapse.setAttribute('aria-expanded',!shut);
    collapse.textContent=shut?'Настройки':'Скрыть настройки';
  };
  $('#object-name').textContent=ui.names[ui.id]||ui.id;
  for(const item of document.querySelectorAll('.rail a[data-object]')){
    item.href='../'+item.dataset.object+'/';
    if(item===object)item.setAttribute('aria-current','page');
  }
  if(!isGlass){
    hero.hidden=true;
    $('.status').hidden=true;
    $('footer').hidden=true;
    const frame=document.createElement('div');
    frame.className='still-preview';
    still=object.cloneNode(true);
    still.removeAttribute('href');
    frame.innerHTML='<div class="rail" aria-hidden="true"></div>';
    frame.firstChild.append(still);
    view.append(frame);
    new ResizeObserver(()=>{
      frame.style.setProperty('--zoom',Math.min(view.clientWidth/160,view.clientHeight/128,5));
    }).observe(view);
  }

  function showFrame(visible){
    for(const img of live){
      img.hidden=!visible;
      img.parentNode.classList.toggle('previewing',visible);
    }
  }
  function needsRender(){
    return isGlass&&!archive&&['material','light','model'].some(k=>!equal(draft[k],ui.settings[k]));
  }
  // At most one preview request is in flight. Drop superseded slider values,
  // but keep showing the most recent completed angle during a turn.
  function queueFrame(){
    if(!needsRender()){
      wanted='';activeImage='';showFrame(false);return;
    }
    wanted=JSON.stringify([draft.material,draft.light,draft.model,draft.color]);
    if(!busy&&!timer)timer=setTimeout(renderFrame,38);
  }
  async function renderFrame(){
    timer=null;
    if(!wanted||busy)return;
    const key=wanted,at=angle;
    busy=true;
    try{
      const blob=await post('preview',{settings:draft,angle:at});
      if(key!==wanted)return;
      const src=URL.createObjectURL(blob);
      const old=frameURL;
      for(const img of live)img.src=src;
      frameURL=src;
      if(old)URL.revokeObjectURL(old);
      showFrame(true);
      activeImage=key;
      if(!saving)notify('Предпросмотр · есть изменения');
    }catch(error){notify(error.message,true)}
    finally{
      busy=false;
      if(wanted&&(wanted!==key||angle!==at))queueFrame();
    }
  }
  ui.angleChanged=next=>{
    if(next===angle)return;
    angle=next;
    if(wanted)queueFrame();
  };

  function update(){
    ui.apply(draft);
    if(still)still.querySelector('.art').style.cssText=art.style.cssText;
    save.disabled=saving||!dirty()||archive;
    reset.disabled=saving||!dirty();
    if(hasPresets)pick.value=String(ui.presets.findIndex(p=>equal(p.light,draft.light)&&equal(p.material,draft.material)));
    if(!saving)notify(archive?'Архивный вариант':dirty()?'Есть изменения':'Как в меню');
    queueFrame();
    if(needsRender()&&!activeImage&&!saving)notify('Обновляем предпросмотр…');
  }
  ui.selected=(id,color)=>{
    document.title=ui.names[ui.id]+' · Мастерская AVGVST';
    if(!isGlass)return;
    archive=id!=='05';
    if(!archive&&!saving&&ui.settings.color)draft.color=color;
    $('#archive-note').hidden=!archive;
    controls.hidden=archive;looks.hidden=archive||!hasPresets;
    update();
  };

  function syncControls(){
    for(const slider of sliders)slider.update();
    update();
  }
  function fillLooks(){
    pick.replaceChildren(new Option('Свои настройки','-1'));
    pick.firstChild.disabled=true;
    ui.presets.forEach((p,i)=>pick.add(new Option(p.name,String(i))));
  }
  looks.hidden=!hasPresets;
  fillLooks();
  pick.onchange=()=>{
    const {light,material}=structuredClone(ui.presets[Number(pick.value)]);
    Object.assign(draft,{light,material});syncControls();
  };
  $('#new-look').onclick=()=>{form.hidden=false;form.querySelector('input').focus()};
  $('#cancel-preset').onclick=()=>{form.hidden=true};
  form.onsubmit=async e=>{
    e.preventDefault();
    try{
      ui.presets=await post('preset',{name:form.querySelector('input').value,settings:draft});
      fillLooks();update();form.reset();form.hidden=true;notify('Пресет сохранён в проекте');
    }catch(error){notify(error.message,true)}
  };

  for(const [section,{name,fields}] of Object.entries(ui.sections)){
    if(!draft[section])continue;
    const details=document.createElement('details');
    details.open=section==='light'||(section==='framing'&&!isGlass);
    const summary=document.createElement('summary');summary.textContent=name;
    details.append(summary);controls.append(details);
    for(const [key,[label,min,max,step,unit]] of Object.entries(fields)){
      const props={label,min,max,step,unit,value:draft[section][key],onChange:n=>{
        draft[section][key]=n;
        sync();
        update();
      }};
      const slider=window.DialKit.mountSlider(details,props);
      function sync(){slider.update({...props,value:draft[section][key]})}
      sliders.push({update:sync});
    }
  }

  reset.onclick=()=>{
    Object.assign(draft,structuredClone(ui.settings));
    if(isGlass)location.hash='05-'+draft.color;
    activeImage='';syncControls();
  };
  window.addEventListener('beforeunload',event=>{
    if(dirty()||saving){event.preventDefault();event.returnValue=true}
  });
  save.onclick=async()=>{
    if(saving||!dirty())return;
    saving=true;
    const pending=structuredClone(draft);
    $('.inspector').inert=$('footer').inert=true;
    update();notify('Сохраняем…');
    const poll=setInterval(async()=>{
      try{
        const {message}=await (await fetch('progress')).json();
        if(saving&&message)notify(message);
      }catch{ /* The save request reports connection failures. */ }
    },750);
    try{
      const state=await post('save',{settings:pending,revision:ui.revision});
      ui.settings=state.settings;ui.revision=state.revision;
      saving=false;
      localStorage.setItem('avgvst-menu-updated',String(Date.now()));
      location.reload();
    }catch(error){
      saving=false;update();notify(error.message,true);
    }finally{
      clearInterval(poll);
      $('.inspector').inert=$('footer').inert=false;
    }
  };
  const id=object.dataset.version;
  ui.selected(id,$('.colors [aria-current]')?.dataset.color||draft.color);
  if(!isGlass)update();
})();
