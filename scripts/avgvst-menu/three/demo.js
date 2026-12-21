import {createDialKit,createDialRoot} from 'dialkit/vanilla';
import 'dialkit/vanilla/styles.css';
import './demo.css';
import {makeRenderer} from './renderer.js';
import {meter} from './meter.js';
import {createCollection} from './collection.js';
import {assignForms,forms,readForms} from './forms.js';

const defaults=MENU_DEFAULTS, sections=MENU_SECTIONS;
const $=s=>document.querySelector(s);
const params=new URLSearchParams(location.search);
const names={hearts:'Hearts',beads:'Beads',lollipops:'Lollipops',echo:'Echo'};
const ids=Object.keys(names);
const id=ids.includes(params.get('model'))?params.get('model'):'beads';
let engine=params.get('engine')==='webp'?'webp':'three';
const label=$('.notice');
const config=window.avgvstMenu;
const drafts=Object.fromEntries(ids.map(key=>[key,{...defaults[key],...structuredClone(config[key])}]));
const draft=drafts[id];
if(document.body.classList.contains('collection')){
  window.menuCollection=createCollection(names,drafts,sections);
}else{
  comparison();
}

function comparison(){
const choices=readForms();
const shapes=engine==='three'?assignForms(choices):{};
function route(model,mode){
  return '?'+new URLSearchParams({model,engine:mode,...choices})+location.hash;
}
const studio=window.menuStudio={id,names,draft};
function report(text){
  label.dataset.error='';
  label.textContent=text;
}
function links(){
  for(const key of ids){
    const el=$('.rail .'+key);
    el.href=route(key,engine);
    if(id===key)el.setAttribute('aria-current','page');
  }
  for(const el of document.querySelectorAll('[data-engine]')){
    el.href=route(id,el.dataset.engine);
    if(el.dataset.engine===engine)el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  }
  $('.original').href='../?'+new URLSearchParams(choices)+location.hash;
  $('.name').textContent=names[id];
  document.title=names[id]+' · '+(engine==='three'?'Three.js':'WebP')+' · AVGVST';
}

function controls(experiment){
  const seed=structuredClone(draft);
  const fields=[];
  const spec={};
  if(forms[id]){
    spec.Форма={type:'select',default:choices[id],options:Object.entries(forms[id]).map(([value,label])=>({value,label}))};
  }
  if(id==='lollipops'){
    spec.Цвет={type:'select',default:draft.color,options:[...document.querySelectorAll('[data-color]')].map(a=>({value:a.dataset.color,label:a.title}))};
  }
  for(const [key,section] of Object.entries(sections)){
    if(!draft[key])continue;
    const folder=spec[section.name]={_collapsed:key!=='light'};
    for(const field of Object.keys(draft[key])){
      if(field==='fade')continue;
      const [text,min,max,step,unit]=section.fields[field];
      const name=text+' '+unit.trim();
      folder[name]=[draft[key][field],min,max,step];
      fields.push({key,field,name,folder:section.name});
    }
  }
  spec.reset={type:'action',label:'Сбросить настройки'};
  let syncing=false;
  function reset(){
    Object.assign(draft,structuredClone(seed));
    syncing=true;
    for(const {key,field,name,folder} of fields)panel.setValue(folder+'.'+name,draft[key][field]);
    if(draft.color){panel.setValue('Цвет',draft.color);location.hash='05-'+draft.color}
    syncing=false;
    studio.apply(draft);
    experiment.redraw();
  }
  const panel=createDialKit(names[id],spec,{id:'three-'+id,onAction:reset});
  createDialRoot({mode:'popover',position:'bottom-right',defaultOpen:false,theme:'light'});
  studio.selected=(_,color)=>{
    if(!seed.color)return;
    draft.color=color;
    syncing=true;panel.setValue('Цвет',color);syncing=false;
    links();
  };
  panel.subscribe(values=>{
    if(syncing)return;
    if(forms[id]&&values.Форма!==choices[id]){
      choices[id]=values.Форма;
      location.href=route(id,engine);
      return;
    }
    if(draft.color&&draft.color!==values.Цвет)location.hash='05-'+values.Цвет;
    for(const {key,field,name,folder} of fields)draft[key][field]=values[folder][name];
    studio.apply(draft);
    experiment.redraw();
  },false);
}
async function start(){
  links();
  $('.colors').hidden=id!=='lollipops';
  $('.scene img').src='../assets/'+id+'/'+(draft.color||'default')+'/poster.webp';
  $('.scene img').alt=names[id];
  let render;
  if(engine==='three'){
    try{
      const draw=await makeRenderer(ids,$('.scene canvas'),id,{shapes});
      render=(key,angle,ctx,color,moving)=>{
        if(key==='lollipops')drafts[key].color=color;
        return draw(key,angle,drafts[key],ctx,moving);
      };
    }catch(error){
      console.error(error);
      $('.scene canvas').replaceWith($('.scene canvas').cloneNode());
      for(const key in shapes)delete $('.rail .'+key).dataset.shape;
      engine='webp';links();
      report('Не удалось запустить 3D. Включён WebP.');
    }
  }
  document.body.dataset.engine=engine;
  const experiment=window.menuExperiment=meter(ids,id,engine,render);
  if(render)controls(experiment);
  else studio.selected=links;
  // Load the same motion and WebP implementation used on /a/menu/.
  const script=document.createElement('script');
  script.src='../menu.js';
  script.onerror=()=>report('Не загрузились элементы управления.');
  document.body.append(script);
}
start().catch(e=>{console.error(e);report('Не удалось открыть просмотр.')});
}
