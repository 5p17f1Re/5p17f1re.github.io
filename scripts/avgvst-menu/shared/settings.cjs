const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..','objects');
const ids=()=>fs.readdirSync(root).filter(id=>/^[a-z][a-z0-9-]*$/.test(id)&&fs.existsSync(path.join(root,id,'settings.json')));
const filename=id=>path.join(root,id,'settings.json');
const read=id=>JSON.parse(fs.readFileSync(filename(id),'utf8'));

// Label, minimum, maximum, step, unit. Both the editor and server use these bounds.
const sections={
  material:{name:'Материал', fields:{
    transparency:['Прозрачность',0,100,1,'%'], frost:['Матовость',0,100,1,'%'],
    saturation:['Насыщенность',0,140,1,'%']
  }},
  light:{name:'Свет', fields:{
    power:['Яркость',0,200,1,'%'], size:['Размер блика',40,200,1,'%'],
    lightX:['По горизонтали',-100,100,1,'%'], lightY:['По вертикали',-70,70,1,'%'],
    rim:['Блик на каёмке',0,200,1,'%']
  }},
  model:{name:'Геометрия', fields:{
    depth:['Глубина палочки',40,74,.5,'%'], shaft:['Толщина палочки',7,20,.5,'%']
  }},
  framing:{name:'Положение',fields:{
    scale:['Масштаб',60,110,1,'%'], x:['Сдвиг по X',-25,25,.5,'%'], y:['Сдвиг по Y',-25,25,.5,'%'],
    tilt:['Наклон',-28,28,.5,'°']
  }},
  motion:{name:'Вращение',fields:{
    period:['Один оборот',1,12,.1,' с'], inertia:['Инерция',0,300,1,' мс'], start:['Стартовый угол',0,359,1,'°'],
    pull:['Сила касания',0,160,1,'%'], spread:['Радиус импульса',40,160,1,'%'],
    settle:['Длительность качания',280,1000,10,' мс'],
    fade:['Исчезновение названия',0,400,10,' мс'], returnMs:['Возврат к YES',250,900,10,' мс']
  }}
};
const palette=['white','rose','amber','yellow','mint'];
function validate(settings,base){
  if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('Неверные настройки');
  const valid={};
  if(base.color){
    if(!palette.includes(settings.color))throw Error('Неизвестный цвет');
    valid.color=settings.color;
  }
  for(const [key,{fields}] of Object.entries(sections)){
    if(!base[key])continue;
    valid[key]={};
    for(const [name,[label,min,max]] of Object.entries(fields)){
      if(!Object.hasOwn(base[key],name))continue;
      const n=settings[key]?.[name];
      if(!Number.isFinite(n)||n<min||n>max)throw Error('Проверьте значение «'+label+'»');
      valid[key][name]=n;
    }
  }
  return valid;
}
const encode=value=>JSON.stringify(value,null,2)+'\n';
module.exports={root,ids,filename,read,sections,palette,validate,encode};
