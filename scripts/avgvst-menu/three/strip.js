export function setupStrip(nav,drivers){
  const row=nav.querySelector('.rail');
  const toggle=nav.querySelector('.collection-toggle');
  const beads=row.querySelector('.beads');
  const candy=row.querySelector('.lollipops');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let disclosure=false,open=false,mouse=false,visible=true;
  const spin=()=>drivers.get('beads').ambient(disclosure&&visible);
  // Only react to cell size changes, never to the strip's animated height.
  const scale=new ResizeObserver(([entry])=>{
    if(!disclosure)return;
    const {width,height}=entry.contentRect;
    if(width&&height){
      const size=Math.min(height,1.3*width);
      beads.style.setProperty('--rest-scale',72/size);
    }
  });
  scale.observe(beads);
  let moveId=0;
  function expand(value){
    if(open===value)return;
    const move=++moveId;
    open=value;
    row.inert=disclosure&&!open;
    toggle.tabIndex=open?-1:0;
    toggle.setAttribute('aria-expanded',String(open));
    nav.toggleAttribute('data-open',open);
    // A ring travelling underneath a stationary pointer is not a hover.
    if(open&&mouse&&!reduced.matches){
      beads.inert=true;
      const motion=beads.getAnimations().filter(a=>a.transitionProperty==='transform');
      Promise.allSettled(motion.map(a=>a.finished)).then(()=>{if(move===moveId)beads.inert=false});
    }else beads.inert=false;
  }
  // Layout and hydration can generate pointerenter under a parked cursor.
  nav.addEventListener('pointermove',e=>{
    if(!disclosure||mouse||e.pointerType==='touch')return;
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
