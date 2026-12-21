const fs=require('node:fs'),path=require('node:path');
const sharp=require('sharp');
const {temporary,compile,raw,read,atlas}=require('../../shared/render.cjs');
const {tint,soften,palettes}=require('./material.cjs');
const model=path.join(__dirname,'model.cpp');
const profile=path.join(__dirname,'profile.bin');

function params({light:l,model:m,material:g}){
  return [m.shaft/100,(m.depth-100)/100,l.power/100,l.size/100,l.lightX*.008,l.lightY*.004,l.rim/100,g.transparency/100,g.frost/100,profile];
}
exports.previewRenderer=async cache=>{
  const render=await compile(model,cache);
  return (settings,angle)=>temporary(async dir=>{
    const w=432,h=504;
    await render(dir,w,h,1,1,false,angle*Math.PI/180,params(settings));
    const data=await soften(read(dir,0),w,h,settings.material.frost);
    return sharp(tint(data,settings.color,settings.material.saturation),{raw:raw(w,h)}).png().toBuffer();
  });
};
exports.sources=[__filename,model,profile,require.resolve('../../shared/camera.h'),require.resolve('./material.cjs'),require.resolve('../../shared/render.cjs')];
exports.render=async (target,settings,progress)=>temporary(async dir=>{
  const render=await compile(model,dir);
  const keys=Object.keys(palettes);
  for(const key of keys)fs.mkdirSync(path.join(target,key),{recursive:true});
  // Every palette shares one pass through the glass. Keep only one sheet in memory.
  async function frames(group,width,height,samples,count){
    const folder=path.join(dir,group);
    await render(folder,width,height,samples,count,group==='nav',0,params(settings));
    return async (start,end)=>{
      const result=[];
      for(let i=start;i<end;i++)result.push(await soften(read(folder,i),width,height,settings.material.frost));
      return color=>result.map(data=>tint(data,color,settings.material.saturation));
    };
  }
  progress('Рендерим крупный план');
  const poster=await (await frames('poster',960,1120,3,1))(0,1);
  for(const key of keys){
    const cover=sharp(poster(key)[0],{raw:raw(960,1120)}).flatten({background:'white'});
    if(key==='yellow')await cover.clone().extract({left:0,top:1119,width:960,height:1}).png().toFile(path.join(target,'pin.png'));
    await cover.webp({quality:95}).toFile(path.join(target,key,'poster.webp'));
  }
  progress('Собираем 288 кадров меню');
  const nav=await (await frames('nav',208,256,3,288))(0,288);
  for(const key of keys)await atlas(nav(key),18,208,256,path.join(target,key,'turn.webp'));
  progress('Считаем поворот крупным планом');
  const hero=await frames('hero',576,672,2,96);
  for(let i=0;i<4;i++){
    progress('Собираем поворот · '+(i+1)+' / 4');
    const tiles=await hero(i*24,i*24+24);
    for(const key of keys)await atlas(tiles(key),4,576,672,path.join(target,key,i+'.webp'),true);
  }
});
