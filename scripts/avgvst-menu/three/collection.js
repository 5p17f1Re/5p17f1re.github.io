import {makeRenderer} from './renderer.js';
import {forms,geometry,readForms,assignForms} from './forms.js';
import {setupStrip} from './strip.js';

const variants={'01':'01 Целиком','02':'02 Серебро','03':'03 Белый','04':'04 Цитрин','05':'05 Блики'};
const colours={white:'Белый',rose:'Розовый',amber:'Янтарный',yellow:'Жёлтый',mint:'Зелёный'};
const angles={front:0,side:90,back:180,other:270};
const select=(value,labels)=>({type:'select',default:value,options:Object.entries(labels).map(([value,label])=>({value,label}))});
const action=label=>({type:'action',label});

const names={hearts:'Hearts',beads:'Beads',lollipops:'Lollipops',echo:'Echo'};
const defaults=MENU_DEFAULTS;
const config=window.avgvstMenu;
const drafts=Object.fromEntries(Object.keys(names).map(key=>[key,{...defaults[key],...structuredClone(config[key])}]));
window.menuCollection=createCollection(names,drafts,MENU_SECTIONS);

function createCollection(names,drafts,sections){
  const initial=structuredClone(drafts);
  const local=document.body.hasAttribute('data-workshop');
  const ids=Object.keys(names);
  const rail=document.querySelector('.collections');
  let layout=rail.dataset.menu||'v1',setLayout,activeVersion;
  const choices=readForms();
  if(layout!=='v1'&&!new URLSearchParams(location.search).has('beads'))choices.beads='ring';
  const saved={
    v1:{beads:'tube',extra:48},
    v2:{beads:'ring',extra:80},
    gray:{beads:'ring',extra:80}
  };
  const shapes=assignForms(choices);
  const requested={...choices};
  const growth='Прибавка при наведении, px';
  const baseAngles=Object.fromEntries(ids.map(key=>[key,drafts[key].motion.start]));
  let extra=48,random=true,drawModel;
  const revision={beads:0,echo:0};
  function resize(value){
    extra=value;
    rail.style.setProperty('--grow',value+'px');
  }
  function switchLayout(next){
    saved[layout]={beads:requested.beads,extra};
    layout=next;
    const state=saved[layout];
    resize(state.extra);
    setLayout(layout);
    const url=new URL(location.href);
    url.searchParams.set('menu',layout);
    url.searchParams.set('beads',state.beads);
    history.replaceState(null,'',url);
    if(page.render)changeShape('beads',state.beads);
    else requested.beads=state.beads;
    redraw();
    refresh();
  }
  function randomAngle(key){
    // Avoid unreadable edge-on starts. The heart can show either inscription.
    const flip=Math.random()<.5?0:180;
    const spread=key==='hearts'?32:shapes[key]==='beads-pair'?15:0;
    const value=spread?flip+(2*Math.random()-1)*spread:Math.random()*360;
    return (Math.round(value)+360)%360;
  }
  function shuffle(keys=ids){
    for(const key of keys){
      const draft=drafts[key];
      draft.motion.start=random?randomAngle(key):baseAngles[key];
      drivers.get(key).apply(draft);
    }
    refresh();
  }
  const drivers=new Map();
  const flags=Object.fromEntries(ids.map(id=>[id,{playing:false,fast:false}]));
  let id='lollipops',version='05',panel,fields=[],syncing=false;
  const driver=()=>drivers.get(id);
  const archive=()=>id==='lollipops'&&version!=='05';
  const page={
    drivers,connect,attachControls,render:null,
    variant:()=>version==='05'?drafts.lollipops.color:version,
    playingChanged(key,on){
      if(flags[key].playing===on)return;
      flags[key].playing=on;
      if(key===id&&panel&&!syncing)sync(()=>panel.setValue('Вращать',on));
    }
  };

  function readHash(){
    const token=location.hash.slice(1).toLowerCase();
    version=Object.hasOwn(variants,token)?token:'05';
    const colour=token.startsWith('05-')?token.slice(3):'';
    if(version==='05')drafts.lollipops.color=Object.hasOwn(colours,colour)?colour:initial.lollipops.color;
  }
  readHash();
  function sync(fn){
    syncing=true;
    try{fn()}finally{syncing=false}
  }

  async function changeShape(key,value){
    const ticket=++revision[key];
    requested[key]=value;
    if(value===choices[key])return;
    const shape=geometry[key][value];
    try{
      await drawModel.load(shape);
      if(ticket!==revision[key]||!page.render)return;
      choices[key]=value;
      shapes[key]=shape;
      document.querySelector('.rail .'+key).dataset.shape=shape;
      const url=new URL(location.href);
      url.searchParams.set(key,value);
      history.replaceState(null,'',url);
      if(random)shuffle([key]);else refresh();
      drivers.get(key).redraw();
    }catch(error){
      if(ticket!==revision[key])return;
      requested[key]=choices[key];
      console.warn('Не загрузилась форма',shape,error);
      refresh();
    }
  }

  function controls(){
    const draft=drafts[id];
    const spec={};
    if(page.render){
      spec.Beads=select(requested.beads,forms.beads);
      spec.Echo=select(requested.echo,forms.echo);
    }
    // Keep the registered default stable when updating object-specific fields.
    spec[growth]=[48,0,96,4];
    spec['Случайные углы']=random;
    spec.shuffle=action('Новые ракурсы');
    spec.Украшение=select(id,names);
    if(id==='lollipops'){
      spec.Вариант=select(version,variants);
      if(!archive())spec.Цвет=select(draft.color,colours);
    }
    spec.Вращать=flags[id].playing;
    spec.Просмотр={_collapsed:true,'Ускорить вдвое':flags[id].fast};
    for(const [key,angle] of Object.entries(angles))spec.Просмотр[key]=action(angle+'°');
    fields=[];
    for(const [group,section] of Object.entries(sections)){
      if(!draft[group])continue;
      if(!page.render||archive()){
        if(!['framing','motion'].includes(group))continue;
      }
      const folder=spec[section.name]={_collapsed:true};
      for(const field of Object.keys(draft[group])){
        if(field==='fade')continue;
        const [text,min,max,step,unit]=section.fields[field];
        const label=text+', '+unit.trim();
        folder[label]=[draft[group][field],min,max,step];
        fields.push({group,field,label,folder:section.name});
      }
    }
    spec.reset=action('Сбросить настройки');
    if(page.render&&!window.menuModels)spec.view=action('Крупный план');
    if(local&&(!page.render||!shapes[id]||shapes[id]===id))spec.edit=action('Открыть в мастерской');
    return spec;
  }

  function refresh(){
    if(!panel)return;
    const spec=controls(),draft=drafts[id];
    const values={Украшение:id,Вращать:flags[id].playing,Просмотр:{'Ускорить вдвое':flags[id].fast}};
    if(page.render){values.Beads=requested.beads;values.Echo=requested.echo}
    values[growth]=extra;
    values['Случайные углы']=random;
    if(spec.Вариант)values.Вариант=version;
    if(spec.Цвет)values.Цвет=draft.color;
    for(const {group,field,folder,label} of fields)(values[folder]??={})[label]=draft[group][field];
    sync(()=>{panel.updateConfig(spec);panel.setValues(values)});
  }

  function apply(){
    driver().apply(drafts[id]);
    driver().redraw();
  }
  function onAction(path){
    if(path==='shuffle'){
      random=true;
      shuffle();
    }else if(path.startsWith('Просмотр.')){
      driver().goto(angles[path.split('.')[1]]);
    }else if(path==='view'){
      window.open('three/?'+new URLSearchParams({model:id,...choices})+location.hash,'_blank','noopener');
    }else if(path==='edit'&&local){
      window.open(id+'/'+(id==='lollipops'?location.hash:''),'_blank','noopener');
    }else if(path==='reset'){
      drafts[id]=structuredClone(initial[id]);
      flags[id].fast=false;
      driver().rotate(false);
      driver().setFast(false);
      if(id==='lollipops'){
        version='05';
        history.replaceState(null,'','#05-'+drafts[id].color);
        driver().select();
      }
      apply();
      driver().goto(drafts[id].motion.start);
      refresh();
    }
  }

  function change(values){
    if(syncing)return;
    const next=activeVersion();
    if(next!==layout){switchLayout(next);return}
    if(values[growth]!==extra)resize(values[growth]);
    if(values['Случайные углы']!==random){
      random=values['Случайные углы'];
      shuffle();
      return;
    }
    if(page.render){
      if(values.Beads!==requested.beads){changeShape('beads',values.Beads);return}
      if(values.Echo!==requested.echo){changeShape('echo',values.Echo);return}
    }
    if(values.Украшение!==id){
      id=values.Украшение;
      refresh();
      return;
    }
    const draft=drafts[id];
    if(id==='lollipops'){
      if(values.Вариант!==version){
        location.hash=values.Вариант==='05'?'05-'+draft.color:values.Вариант;
        return;
      }
      if(!archive()&&values.Цвет!==draft.color){
        location.hash='05-'+values.Цвет;
        return;
      }
    }
    if(values.Вращать!==flags[id].playing)driver().rotate(values.Вращать);
    const fast=values.Просмотр['Ускорить вдвое'];
    if(fast!==flags[id].fast){flags[id].fast=fast;driver().setFast(fast)}
    let changed=false;
    for(const {group,field,folder,label} of fields){
      const value=values[folder][label];
      if(value===draft[group][field])continue;
      draft[group][field]=value;
      changed=true;
    }
    if(changed){
      if(!random)baseAngles[id]=draft.motion.start;
      apply();
    }
  }

  function attachControls({createDialKit,createDialRoot,registerVersions}){
    panel=createDialKit('Меню',controls(),{id:'avgvst-collection',persist:false,onAction});
    activeVersion=registerVersions(panel,layout,growth);
    createDialRoot({mode:'popover',position:'bottom-right',defaultOpen:false,theme:'light'});
    panel.subscribe(change,false);
    refresh();
  }

  function loadControls(){
    if(window.menuModels||new URLSearchParams(location.search).get('controls')==='0')return;
    const style=document.createElement('link');
    style.rel='stylesheet';
    style.href='three/dist/dials.css';
    const script=document.createElement('script');
    script.src='three/dist/dials.js';
    style.onload=()=>document.head.append(script);
    document.head.append(style);
  }

  function connect(){
    setLayout=setupStrip(rail,drivers);
    resize(saved[layout].extra);
    setLayout(layout);
    window.addEventListener('hashchange',()=>{
      readHash();
      drivers.get('lollipops').select();
      if(id==='lollipops')refresh();
    });
    window.addEventListener('keydown',e=>{
      if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.defaultPrevented||
        e.target.closest?.('.dialkit-root,.dialkit-version-overlay,button,a,input,select,textarea,[contenteditable]'))return;
      if(/^[1-5]$/.test(e.key))location.hash=e.key==='5'?'05-'+drafts.lollipops.color:'0'+e.key;
      if(e.code==='Space'){e.preventDefault();driver().rotate(!flags[id].playing)}
    });
    if(local)window.addEventListener('storage',e=>{if(e.key==='avgvst-menu-updated')location.reload()});
    if(window.menuModels||location.protocol!=='file:')enable3D();
    else onLost();
  }

  function redraw(){
    for(const item of drivers.values())item.redraw();
  }
  function reveal(){
    if(!rail.hasAttribute('data-loading'))return;
    rail.removeAttribute('data-loading');
    requestAnimationFrame(()=>requestAnimationFrame(loadControls));
  }
  function onLost(){
    page.render=null;
    rail.dataset.fallback='';
    for(const key in shapes)document.querySelector('.rail .'+key).removeAttribute('data-shape');
    shuffle();
    redraw();
    reveal();
  }
  async function enable3D(){
    try{
      drawModel=await makeRenderer(ids,null,null,{base:'three/',onLost,shapes,thumbnails:true});
      shuffle();
      page.render=(key,angle,ctx,colour)=>{
        if(key==='lollipops'&&colour!==drafts[key].color)return false;
        return drawModel(key,angle,drafts[key],ctx,true,layout==='v2');
      };
      if(requested.beads!==choices.beads)changeShape('beads',requested.beads);
      redraw();
      reveal();
    }catch(error){
      console.warn('Меню использует кадры WebP.',error);
      onLost();
    }
  }
  return page;
}
