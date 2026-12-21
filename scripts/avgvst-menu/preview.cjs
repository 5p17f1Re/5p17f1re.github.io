const sharp = require('sharp'), path = require('node:path');
const dir = 'public/a/menu/assets/lollipops/';
const names=['white','rose','amber','yellow','mint'];
const width=300,height=350,columns=names.length;
const raw={width:columns*width,height,channels:3};
async function makeFrames(){
 const input=await Promise.all(names.map(name=>sharp(path.join(dir,name,'poster.webp')).resize(width,height).png().toBuffer()));
 await sharp({create:{...raw,background:'#fff'}}).composite(input.map((input,i)=>({input,left:i*width,top:0}))).png().toFile('preview/AVGVST-Menu.png');
 const wrap=[];
 for(let s=0;s<4;s++){
   const sheet=await Promise.all(names.map(name=>sharp(path.join(dir,name,s+'.webp')).resize(width*4,height*6).removeAlpha().raw().toBuffer()));
   for(let j=0;j<24;j++){
    const frame=Buffer.alloc(width*columns*height*3);
    for(let i=0;i<columns;i++)for(let y=0;y<height;y++){
      const index=(Math.floor(j/4)*height+y)*width*4*3+(j%4)*width*3;
      sheet[i].copy(frame,(y*columns+i)*width*3,index,index+width*3);
    }
    if(s===0 && j<2)wrap.push(Buffer.from(frame));
    if(!process.stdout.write(frame))await new Promise(r=>process.stdout.once('drain',r));
   }
 }
 for(const a of wrap)process.stdout.write(a);
}
makeFrames().catch(e=>{console.error(e);process.exitCode=1});
