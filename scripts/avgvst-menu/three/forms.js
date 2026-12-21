// The collection URLs keep the same four navigation destinations. These IDs
// refer to alternative geometries within a collection, not additional links.
export const forms={
  beads:{tube:'Трубка на цепочке',pair:'Сцепленные серьги',ring:'Кольцо'},
  echo:{phase2:'Фаза 2',phase3:'Фаза 3'}
};
export const geometry={
  beads:{tube:'beads-tube',pair:'beads-pair',ring:'beads'},
  echo:{phase2:'echo-phase2',phase3:'echo'}
};

export function readForms(){
  const query=new URLSearchParams(location.search);
  const choices={beads:'tube',echo:'phase2'};
  for(const key in choices){
    const value=query.get(key);
    if(Object.hasOwn(forms[key],value))choices[key]=value;
  }
  return choices;
}

export function assignForms(choices){
  const shapes={};
  for(const [key,value] of Object.entries(choices)){
    shapes[key]=geometry[key][value];
    document.querySelector('.rail .'+key).dataset.shape=shapes[key];
  }
  return shapes;
}
