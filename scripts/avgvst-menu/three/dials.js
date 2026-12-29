import {createDialKit,createDialRoot,DialStore} from 'dialkit/vanilla';
import 'dialkit/vanilla/styles.css';

// Use the built-in version gallery, including when opening a direct link.
function registerVersions(panel,initial,growth){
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

window.menuCollection.attachControls({createDialKit,createDialRoot,registerVersions});
