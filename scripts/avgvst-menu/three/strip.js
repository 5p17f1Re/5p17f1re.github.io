import {DialStore} from 'dialkit/vanilla';

export function menuVersion(){
  const value=new URLSearchParams(location.search).get('menu');
  return value==='v2'||value==='gray'?value:'v1';
}

// Use the built-in version gallery, including when opening a direct link.
export function registerVersions(panel,initial,growth){
  const {id}=panel;
  panel.setValue(growth,80);
  const black=DialStore.savePreset(id,'V2');
  const gray=DialStore.savePreset(id,'V2 · Серая');
  DialStore.clearActivePreset(id);
  if(initial!=='v1')DialStore.loadPreset(id,initial==='gray'?gray:black);
  const variants=new Map([[null,'v1'],[black,'v2'],[gray,'gray']]);
  let last=initial;
  return ()=>{
    const active=DialStore.getActivePresetId(id);
    // A user-created copy starts with its parent's layout.
    if(!variants.has(active))variants.set(active,last);
    last=variants.get(active);
    return last;
  };
}

export function setupStrip(nav,drivers){
  const row=nav.querySelector('.rail');
  const toggle=nav.querySelector('.collection-toggle');
  const beads=row.querySelector('.beads');
  const candy=row.querySelector('.lollipops');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let disclosure=false,open=false,mouse=false,visible=true;
  const spin=()=>drivers.get('beads').ambient(disclosure&&!open&&visible);
  function expand(value){
    if(open===value)return;
    open=value;
    row.inert=disclosure&&!open;
    toggle.tabIndex=open?-1:0;
    toggle.setAttribute('aria-expanded',String(open));
    nav.toggleAttribute('data-open',open);
    // A ring travelling underneath a stationary pointer is not a hover.
    if(open&&mouse&&!reduced.matches){
      beads.inert=true;
      const motion=beads.getAnimations().filter(a=>a.transitionProperty==='left');
      Promise.allSettled(motion.map(a=>a.finished)).then(()=>{beads.inert=false});
    }else beads.inert=false;
    spin();
  }
  nav.addEventListener('pointerenter',e=>{
    if(!disclosure||e.pointerType==='touch')return;
    mouse=true;
    expand(true);
  });
  nav.addEventListener('pointerleave',e=>{
    if(!disclosure||e.pointerType==='touch')return;
    mouse=false;
    if(!row.querySelector(':focus-visible'))expand(false);
  });
  toggle.addEventListener('click',e=>{
    if(!disclosure||open)return;
    expand(true);
    if(e.detail===0)row.querySelector('a').focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',e=>{
    if(open&&!nav.contains(e.target))expand(false);
  },{passive:true});
  nav.addEventListener('focusout',e=>{
    if(e.target===toggle&&!e.relatedTarget)return;
    if(open&&!mouse&&!nav.contains(e.relatedTarget))expand(false);
  });
  nav.addEventListener('keydown',e=>{
    if(!open||e.key!=='Escape')return;
    e.preventDefault();
    expand(false);
    toggle.focus({preventScroll:true});
  });
  if('IntersectionObserver' in window)new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    spin();
  }).observe(nav);

  return function setVersion(version){
    // DOM and tab order follow the visible version. The same canvas keeps
    // its orientation as the ring travels from the left to the third slot.
    mouse=false;
    disclosure=version!=='v1';
    nav.setAttribute('data-menu',version);
    nav.classList.toggle('disclosure',disclosure);
    if(disclosure)candy.after(beads);
    else candy.before(beads);
    expand(false);
    row.inert=disclosure;
    spin();
  };
}
