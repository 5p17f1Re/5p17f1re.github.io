(() => {
  const ui=window.menuStudio;
  const $=s=>document.querySelector(s);
  const object=$('.rail [data-object="'+ui.id+'"]');
  const draft=ui.draft=structuredClone(ui.settings);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const dirty=()=>!same(draft,ui.settings);
  const name=ui.names[ui.id];
  document.title=name+' · Мастерская AVGVST';
  $('header').insertAdjacentHTML('beforeend','<span class="studio-heading">Мастерская</span><output class="studio-status" aria-live="polite"></output><a href="../" class="back-to-menu">← К меню</a>');
  const status=$('.studio-status');
  for(const item of document.querySelectorAll('.rail a[data-object]')){
    item.href='../'+item.dataset.object+'/';
    if(item===object)item.setAttribute('aria-current','page');
  }
  const live=[$('.scene .swing'),object.querySelector('.art')].map(el=>{
    const img=new Image();
    img.className='live-frame';img.hidden=true;img.alt='';
    el.append(img);return img;
  });
  const glass=!!draft.color;
  let version=object.dataset.version||'05',angle=draft.motion.start;
  let syncing=false,saving=false,playing=false,fast=false;
  let wanted='',busy=false,timer,frameURL;
  const archive=()=>version!=='05';
  function notify(message,error=false){
    status.textContent=message;
    status.toggleAttribute('data-error',error);
  }
  async function post(action,data){
    const res=await fetch(action,{method:'POST',headers:{'Content-Type':'application/json','X-Avgvst-Studio':ui.token},body:JSON.stringify(data)});
    if(!res.ok)throw Error((await res.json()).error);
    return action==='preview'?res.blob():res.json();
  }
  function showFrame(visible){
    for(const img of live){
      img.hidden=!visible;
      img.parentNode.classList.toggle('previewing',visible);
    }
  }
  // Serialize renders. Superseded settings are dropped, but while rotating,
  // keep displaying the most recent completed angle until the next is ready.
  function queueFrame(){
    if(!wanted||busy||timer)return;
    timer=setTimeout(renderFrame,32);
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
      for(const img of live)img.src=src;
      if(frameURL)URL.revokeObjectURL(frameURL);
      frameURL=src;
      showFrame(true);
    }catch(error){if(!saving&&key===wanted)notify(error.message,true)}
    finally{
      busy=false;
      if(wanted&&(wanted!==key||angle!==at))queueFrame();
    }
  }
  ui.angleChanged=next=>{
    if(next===angle)return;
    angle=next;
    queueFrame();
  };
  function update(){
    ui.apply(draft);
    if(!saving)notify(archive()?'Архивный вариант':dirty()?'Есть изменения':'Как в меню');
    const render=!archive()&&['material','light','model'].some(k=>!same(draft[k],ui.settings[k]));
    const key=render?JSON.stringify([draft.material,draft.light,draft.model,draft.color]):'';
    if(key===wanted)return;
    wanted=key;
    if(!wanted)showFrame(false);
    else queueFrame();
  }

  // Controls and folders are registered with DialKit. Only keys supported by
  // the current renderer appear in its panel and are copied from a preset.
  const groups=Object.entries(ui.sections).filter(([key])=>draft[key]).map(([key,{name,fields}])=>({
    key,name,fields:Object.keys(draft[key]).filter(field=>field!=='fade').map(field=>{
      const [text,min,max,step,unit]=fields[field];
      const label=unit==='°'?text+' °':text+', '+unit.trim();
      return {field,label,min,max,step};
    })
  }));
  function matchPreset(){
    return ui.presets.find(p=>['light','material'].every(k=>
      Object.keys(draft[k]).every(field=>p[k][field]===draft[k][field])))?.name||'';
  }
  const select=(value,options)=>({type:'select',default:value,options});
  const action=label=>({type:'action',label});
  const variants=[...document.querySelectorAll('[data-key]')].map(el=>({value:el.dataset.key,label:el.dataset.key+' '+el.lastChild.textContent}));
  const colors=[...document.querySelectorAll('[data-color]')].map(el=>({value:el.dataset.color,label:el.title}));
  function config(){
    const spec={};
    if(glass)spec.Вариант=select(version,variants);
    if(glass&&!archive())spec.Цвет=select(draft.color,colors);
    spec.Вращать=playing;
    spec.Просмотр={
      _collapsed:true,'Ускорить вдвое':fast,
      front:action('0°'),side:action('90°'),back:action('180°'),other:action('270°')
    };
    if(archive())return spec;
    spec.Пресет=select(matchPreset(),[{value:'',label:'Свои настройки'},...ui.presets.map(p=>({value:p.name,label:p.name}))]);
    for(const {key,name,fields} of groups){
      const folder=spec[name]={_collapsed:key!=='light'||matchMedia('(max-height: 834px)').matches};
      for(const {field,label,min,max,step} of fields)folder[label]=[draft[key][field],min,max,step];
    }
    spec['Новый пресет']={_collapsed:true,Название:{type:'text',default:'',placeholder:'Свет и материал'},add:action('Сохранить пресет')};
    spec.reset=action('Сбросить');
    spec.save=action('Сохранить в меню');
    return spec;
  }
  const panel=window.DialKit.createDialKit(name,config(),{id:'avgvst-'+ui.id,onAction});
  const defaultOpen=matchMedia('(min-width: 741px)').matches;
  const onOpenChange=open=>document.body.classList.toggle('dials-open',open);
  onOpenChange(defaultOpen);
  const root=window.DialKit.createDialRoot({
    mode:'popover',position:'bottom-right',defaultOpen,onOpenChange
  });
  function syncControls(rebuild=false){
    const values={Вращать:playing,Просмотр:{'Ускорить вдвое':fast}};
    if(glass)values.Вариант=version;
    if(!archive()){
      if(glass)values.Цвет=draft.color;
      values.Пресет=matchPreset();
      for(const {key,name,fields} of groups){
        values[name]=Object.fromEntries(fields.map(({field,label})=>[label,draft[key][field]]));
      }
    }
    syncing=true;
    try{
      if(rebuild)panel.updateConfig(config());
      panel.setValues(values);
    }finally{syncing=false}
  }
  ui.playingChanged=value=>{
    if(playing===value)return;
    playing=value;
    syncing=true;
    try{panel.setValue('Вращать',value)}finally{syncing=false}
  };
  ui.selected=(id,color)=>{
    const wasArchive=archive();
    version=id;
    if(!archive()&&glass&&!saving)draft.color=color;
    syncControls(wasArchive!==archive());
    update();
  };
  panel.subscribe(values=>{
    if(syncing||saving)return;
    if(glass&&values.Вариант!==version){
      location.hash=values.Вариант==='05'?'05-'+draft.color:values.Вариант;
      return;
    }
    if(values.Вращать!==playing)ui.rotate(values.Вращать);
    if(values.Просмотр['Ускорить вдвое']!==fast){
      fast=values.Просмотр['Ускорить вдвое'];
      ui.setFast(fast);
    }
    if(archive())return;
    if(glass&&values.Цвет!==draft.color){
      draft.color=values.Цвет;
      location.hash='05-'+draft.color;
    }
    const preset=ui.presets.find(p=>p.name===values.Пресет);
    const applyPreset=preset&&preset.name!==matchPreset();
    for(const {key,name,fields} of groups){
      for(const {field,label} of fields){
        draft[key][field]=applyPreset&&preset[key]?.[field]!=null?preset[key][field]:values[name][label];
      }
    }
    if(applyPreset||values.Пресет!==matchPreset())syncControls();
    update();
  },false);

  async function onAction(path){
    if(saving)return;
    if(path.startsWith('Просмотр.')){
      const angles={front:0,side:90,back:180,other:270};
      ui.goto(angles[path.split('.')[1]]);
      return;
    }
    if(archive())return;
    if(path==='reset'){
      Object.assign(draft,structuredClone(ui.settings));
      fast=false;
      ui.setFast(false);
      ui.rotate(false);
      ui.goto(draft.motion.start);
      if(glass)location.hash='05-'+draft.color;
      syncControls();update();
    }
    if(path==='Новый пресет.add'){
      const name=panel.getValues()['Новый пресет'].Название;
      try{
        ui.presets=await post('preset',{name,settings:draft});
        syncControls(true);
        panel.setValue('Новый пресет.Название','');
        notify('Пресет сохранён в проекте');
      }catch(error){notify(error.message,true)}
    }
    if(path==='save')await save();
  }
  window.addEventListener('beforeunload',event=>{
    if(dirty()||saving){event.preventDefault();event.returnValue=true}
  });
  async function save(){
    if(!dirty()){notify('Уже сохранено');return}
    saving=true;
    root.element.inert=true;
    notify('Сохраняем…');
    const poll=setInterval(async()=>{
      try{
        const {message}=await (await fetch('progress')).json();
        if(saving&&message)notify(message);
      }catch{ /* The save request reports connection failures. */ }
    },750);
    try{
      const state=await post('save',{settings:draft,revision:ui.revision});
      ui.settings=state.settings;ui.revision=state.revision;
      localStorage.setItem('avgvst-menu-updated',String(Date.now()));
      location.reload();
    }catch(error){notify(error.message,true)}
    finally{
      saving=false;
      clearInterval(poll);
      root.element.inert=false;
    }
  }
  const color=$('.colors [aria-current]')?.dataset.color;
  if(glass&&version==='05'&&color&&location.hash==='#05-'+color)draft.color=color;
  syncControls();
  update();
})();
