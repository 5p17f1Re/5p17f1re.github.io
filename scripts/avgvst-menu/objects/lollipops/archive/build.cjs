// Rebuild the four frozen comparison studies without any external project folders.
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const {assets,raw,read,compile,atlas,temporary}=require('../../../shared/render.cjs');

async function silver(dir, key) {
  const full=key==='01';
  const [w,h,bx,by,blur]=full?[176,48,10,3,.68]:[316,86,18,5,.77];
  const mask=await sharp(fs.readFileSync(path.join(assets,'avgvst.svg')),{density:360}).trim({threshold:1})
    .resize(w-bx*2,h-by*2,{fit:'contain',background:'#0000'})
    .extend({left:bx,right:bx,top:by,bottom:by,background:'#0000'})
    .extractChannel('alpha').blur(blur).flip().raw().toBuffer();
  const mesh=require('./'+key+'/pendant.cjs')({w,h,mask});
  const render=require('./'+key+'/studio.cjs')(mesh);
  function frame(width,height,zoom,yaw,roll,pitch,aa,dy=0) {
    return sharp(Buffer.from(render(width*aa,height*aa,zoom*aa,yaw,roll,pitch,0,dy*aa)),
      {raw:raw(width*aa,height*aa)}).resize(width,height);
  }
  const cover=full?frame(720,840,16.9,0,-36.22,-12,2):frame(960,1120,72,0,0,16,2,65);
  await sharp(await cover.png().toBuffer()).flatten({background:'white'}).webp({quality:95}).toFile(path.join(dir,'poster.webp'));
  const tiles=[];
  for(let i=0;i<144;i++) {
    const tile=full?frame(208,256,4.96,i*2.5,143.78,-8,3,20):frame(208,256,15.4,i*2.5,0,16,3,29);
    tiles.push(await tile.raw().toBuffer());
  }
  await atlas(tiles,12,208,256,path.join(dir,'turn.webp'),false,full?94:91,true);
  for(let s=0;s<4;s++){
    const frames=[];
    for(let i=0;i<24;i++){
      const a=(s*24+i)*3.75;
      frames.push(Buffer.from(full?render(576,672,13.52,a,-36.22,-12):render(576,672,43.2,a,0,16,0,39)));
    }
    await atlas(frames,4,576,672,path.join(dir,s+'.webp'),true,90);
  }
}

async function originalGlass(dir,key,temp) {
  const render=await compile(path.join(__dirname,key+'.cpp'),temp);
  const count=key==='03'?144:288, sheets=key==='03'?2:3;
  const src=name=>path.join(temp,name);
  async function closeup(group,k,width,height){
    const spec={raw:raw(width,height)},data=read(src(group),k),r=width*.45,cy=height*625/1120;
    const soft=await sharp(data,spec).blur(r*.012).raw().toBuffer();
    const clamp=x=>Math.min(1,Math.max(0,x));
    for(let y=Math.floor(cy-.97*r);y<cy-.34*r;y++){
      const v=(cy-y)/r;
      const mix=clamp((.97-v)/.24)*clamp((v-.34)/.10);
      for(let x=Math.floor(width/2-.28*r);x<width/2+.28*r;x++){
        const amt=mix*clamp((.28-Math.abs(x-width/2)/r)/.07);
        const offset=(y*width+x)*4;
        for(let c=offset;c<offset+3;c++)data[c]=Math.round(data[c]+(soft[c]-data[c])*amt);
      }
    }
    return sharp(data,spec);
  }
  await render(src('poster'),960,1120,3,1,false);
  await (await closeup('poster',0,960,1120)).flatten({background:'white'}).webp({quality:95}).toFile(path.join(dir,'poster.webp'));
  await render(src('nav'),208,256,3,count,true);
  await atlas(Array.from({length:count},(_,i)=>read(src('nav'),i)),count===144?12:18,208,256,path.join(dir,'turn.webp'),false,93,true);
  await render(src('hero'),864,1008,2,24*sheets,false);
  for(let s=0;s<sheets;s++){
    const tiles=[];
    for(let i=0;i<24;i++) {
      const img=await closeup('hero',s*24+i,864,1008);
      tiles.push(await img.flatten({background:'#fff'}).resize(576,672).ensureAlpha().raw().toBuffer());
    }
    await atlas(tiles,4,576,672,path.join(dir,s+'.webp'),true,92,true);
  }
}

exports.rebuild=async (target,key)=>{
  const dir=path.join(target,key);
  fs.mkdirSync(dir,{recursive:true});
  if(key<'03') await silver(dir,key);
  else await temporary(temp=>originalGlass(dir,key,temp));
};
