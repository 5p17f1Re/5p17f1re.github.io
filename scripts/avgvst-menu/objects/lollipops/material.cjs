const palettes={
 white:['47434a','858289','adaeb4','cacbd0','e6e5e5','f5f4f2','fffefa'],
 yellow:['784210','b47a17','dda820','ffd539','ffe472','fff5ad','fffce1'],
 amber:['5f2512','aa501d','d98a39','ffbf61','ffd695','fff0c1','fff8e0'],
 rose:['783446','ae5972','cf8fa4','e7afc6','f0cadd','ffe1f1','fff4f9'],
 mint:['023e32','006446','0c9d6d','34c788','76e6b3','affaD5','e1ffea']
};
const tables=Object.fromEntries(Object.entries(palettes).map(([name,array])=>{
 const colors=array.map(s=>Buffer.from(s,'hex'));
 return [name,Array.from({length:256},(_,i)=>{
 const t=i/255*6,idx=Math.min(5,Math.floor(t));
 return [0,1,2].map(k=>colors[idx][k]+(colors[idx+1][k]-colors[idx][k])*(t-idx));
 })];
}));
function tint(input,color,saturation=100){
 const out=Buffer.from(input),lut=tables[color];
 for(let off=0;off<out.length;off+=4){
   if(!out[off+3])continue;
   const val=out[off],w=out[off+1]/255,m=out[off+2]/255,co=lut[val];
   const mono=.2126*co[0]+.7152*co[1]+.0722*co[2];
   for(let j=0;j<3;j++){
     const c=mono+(co[j]-mono)*saturation/100;
     out[off+j]=Math.max(0,Math.min(255,Math.round((c+(255-c)*w)*(1-m)+val*m)));
   }
 }
 return out;
}
// Defocus the silhouette in the shared light field, before tinting. Sharp
// premultiplies the alpha so no black or white matte leaks into the rail.
async function soften(input,width,height,frost=25){
 const sharp=require('sharp');
 const raw={width,height,channels:4};
 const r=width*.45;
 const soft=await sharp(input,{raw}).blur(Math.max(.35,r*(.003+.00012*frost))).raw().toBuffer();
 const clamp=v=>Math.min(1,Math.max(0,v));
 const result=Buffer.from(input);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const u=Math.abs(x+.5-width/2)/r,v=(y+.5-height/2)/r;
   const edge=clamp((u*u+v*v-.78)/.18)*clamp((1.045-v)/.055);
   const stem=clamp((.29-u)/.074)*clamp((v-.14)/.11)*clamp((1.012-v)/.1);
   const weight=Math.max(edge,stem,.14+.008*(frost-25));
   const i=(y*width+x)*4;
   for(let c=i;c<i+4;c++)result[c]=Math.round(input[c]+(soft[c]-input[c])*weight);
 }
 return result;
}
module.exports={tint,palettes,soften}
