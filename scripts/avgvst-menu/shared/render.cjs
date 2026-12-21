const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {promisify} = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const sharp = require('sharp');

const page = path.resolve(__dirname, '../../../public/a/menu');
const assets = path.join(page, 'assets');
const raw = (width, height) => ({width, height, channels:4});
const read = (dir, i) => fs.readFileSync(path.join(dir, String(i).padStart(3,'0')+'.rgba'));

async function temporary(work) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'avgvst-render-'));
  try {return await work(temp)}
  finally {fs.rmSync(temp,{recursive:true,force:true})}
}

async function compile(source, temp) {
  const binary=path.join(temp, path.basename(source,'.cpp'));
  await execFile(process.env.CXX || 'c++', ['-O3','-ffast-math','-std=c++17','-pthread',source,'-o',binary]);
  return async (where, width, height, samples, count, nav, angle=0, options=[]) => {
    fs.mkdirSync(where,{recursive:true});
    await execFile(binary,[width,height,samples,count,Number(nav),where,angle,...options].map(String));
  };
}

async function atlas(tiles, cols, w, h, output, white=false, quality=87, legacy=false) {
  const base={create:{...raw(w*cols, h*tiles.length/cols),background:white?'#fff':'#0000'}};
  const items=tiles.map((input,i)=>({input,raw:raw(w,h),left:(i%cols)*w,top:Math.floor(i/cols)*h}));
  await sharp(base).composite(items).webp({quality,alphaQuality:100,effort:legacy?5:4,smartSubsample:!legacy}).toFile(output);
  if(!white) await sharp(output).extract({left:0,top:0,width:w,height:h}).png().toFile(path.join(path.dirname(output),'icon.png'));
}
module.exports={page,assets,raw,read,temporary,compile,atlas};
