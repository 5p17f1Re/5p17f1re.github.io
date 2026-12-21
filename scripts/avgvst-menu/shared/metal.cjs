const fs=require('node:fs'),path=require('node:path');
const sharp=require('sharp');
const {temporary,compile,raw,read,atlas}=require('./render.cjs');

function params({light,material}){
  return [light.power,light.size,light.lightX,light.lightY,light.rim,material.frost].map(n=>n/100);
}

module.exports=function metal(entry){
  const model=path.join(path.dirname(entry),'model.cpp');
  const sources=[entry,model,__filename,require.resolve('./render.cjs')];

  async function previewRenderer(cache){
    const render=await compile(model,cache);
    return (settings,angle)=>temporary(async dir=>{
      await render(dir,432,504,2,1,false,angle*Math.PI/180,params(settings));
      return sharp(read(dir,0),{raw:raw(432,504)}).png().toBuffer();
    });
  }

  const render=(target,settings,progress)=>temporary(async dir=>{
    const run=await compile(model,dir);
    const dest=path.join(target,'default');
    fs.mkdirSync(dest,{recursive:true});
    const args=params(settings);
    // Sample coverage is baked into the alpha channel by each model.
    // Keep the rail transparent and composite the detail view over white.
    progress('Рендерим крупный план');
    await run(dir,960,1120,3,1,false,0,args);
    await sharp(read(dir,0),{raw:raw(960,1120)}).flatten({background:'white'})
      .webp({quality:95}).toFile(path.join(dest,'poster.webp'));

    const tiles=(start,count)=>Array.from({length:count},(_,i)=>read(dir,start+i));
    progress('Собираем 288 кадров меню');
    await run(dir,208,256,3,288,true,0,args);
    await atlas(tiles(0,288),18,208,256,path.join(dest,'turn.webp'),false,92);

    progress('Считаем поворот крупным планом');
    await run(dir,576,672,2,96,false,0,args);
    for(let i=0;i<4;i++){
      progress('Собираем поворот · '+(i+1)+' / 4');
      await atlas(tiles(i*24,24),4,576,672,path.join(dest,i+'.webp'),true,91);
    }
  });
  return {sources,previewRenderer,render};
};
