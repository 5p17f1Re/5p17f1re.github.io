// The editor and all write endpoints exist only on the local loopback server.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {ids,read,sections,validate,encode}=require('./shared/settings.cjs');
const {page}=require('./shared/render.cjs');
const {build,modelFor,revision,replace}=require('./build.cjs');
const base='/a/menu/';
const presetsDir=path.join(__dirname,'presets');
const work=path.join(__dirname,'workshop');
const resources={
  'controls.js':require.resolve('dialkit/vanilla/browser.js'),
  'controls.css':require.resolve('dialkit/vanilla/styles.css'),
  'studio.css':path.join(work,'studio.css'),
  'studio.js':path.join(work,'studio.js')
};
const types={jpg:'image/jpeg',woff2:'font/woff2',otf:'font/otf',glb:'model/gltf-binary',png:'image/png',svg:'image/svg+xml',webp:'image/webp',css:'text/css',js:'text/javascript',html:'text/html'};
const text=f=>fs.readFileSync(f,'utf8');
const readPresets=()=>fs.readdirSync(presetsDir).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(text(path.join(presetsDir,f))));
const names={lollipops:'Lollipops',hearts:'Hearts',beads:'Beads',echo:'Echo'};
const inspection=require('./shared/inspection.cjs');

function html(id,token){
  if(!id)return text(path.join(page,'index.html')).replace('<body class="collection">','<body class="collection" data-workshop>');
  const source=inspection();
  const css='<link rel="stylesheet" href="'+base+'_local/studio.css">';
  const settings=read(id);
  const data={id,token,names,revision:revision(id),settings,sections,presets:readPresets()};
  const inject='<script>window.menuStudio='+JSON.stringify(data).replaceAll('<','\\u003c')+'</script>';
  const scripts='<script src="../_local/controls.js"></script><script src="../_local/studio.js"></script>';
  return source.replaceAll('src="assets/','src="../assets/').replace('href="menu.css"','href="../menu.css"')
    .replace('</head>','<link rel="stylesheet" href="../_local/controls.css">'+css+inject+'</head>')
    .replace('<body>','<body class="editing">')
    .replace('../assets/lollipops/white/poster.webp','../assets/'+id+'/'+(settings.color||'default')+'/poster.webp')
    .replace('<script src="menu.js"></script>','<script src="../menu.js"></script>'+scripts);
}

function server(){
  const token=randomUUID(),busy=new Map(),previews=new Map();
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'avgvst-studio-'));
  const dispose=()=>fs.rmSync(temp,{recursive:true,force:true});
  const app=http.createServer(async(req,res)=>{
    const send=(code,type,data)=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});res.end(data)};
    const json=(data,status=200)=>send(status,'application/json',JSON.stringify(data));
    const host='127.0.0.1:'+app.address().port;
    if(req.headers.host!==host && req.headers.host!=='localhost:'+app.address().port)return json({error:'Недопустимый адрес'},403);
    try{
      const url=new URL(req.url,'http://'+host);
      const route=decodeURIComponent(url.pathname);
      const redirect=to=>{res.writeHead(302,{Location:to});res.end()};
      if(route==='/'||route===base.slice(0,-1))return redirect(base);
      if(!route.startsWith(base))return json({error:'Нет страницы'},404);
      const parts=route.slice(base.length).split('/');
      const [id,op]=parts;
      const known=Object.hasOwn(names,id)&&ids().includes(id);
      if(id==='three'&&parts.length===1)return redirect(base+'three/'+url.search);
      if(id==='three'&&parts.length===2&&!op&&req.method==='GET'){
        return send(200,'text/html; charset=utf-8',text(path.join(page,'three','index.html')));
      }
      if(known&&parts.length===1)return redirect(base+id+'/');
      if(req.method==='GET'){
        if(!id||id==='index.html'||(known&&parts.length===2&&!op))return send(200,'text/html; charset=utf-8',html(known?id:null,token));
        if(known&&op==='progress')return json({message:busy.get(id)});
        const file=id==='_local'?Object.hasOwn(resources,op)&&resources[op]:path.resolve(page,...parts);
        if(!file||id!=='_local'&&(!file.startsWith(page+path.sep)||!fs.existsSync(file)||!fs.realpathSync(file).startsWith(page+path.sep)))return json({error:'Нет файла'},404);
        const type=types[path.extname(file).slice(1)];
        if(!type||!fs.statSync(file).isFile())return json({error:'Нет файла'},404);
        return send(200,type,fs.readFileSync(file));
      }
      if(req.method!=='POST'||!known||parts.length!==2||req.headers.origin!=='http://'+req.headers.host||
        req.headers['x-avgvst-studio']!==token||req.headers['content-type']!=='application/json')return json({error:'Обновите страницу мастерской'},403);
      let body='';
      req.setEncoding('utf8');
      for await(const part of req){body+=part;if(body.length>8192)return json({error:'Слишком большой запрос'},413)}
      const input=JSON.parse(body),settings=validate(input.settings,read(id));
      if(op==='preview'&&modelFor(id)){
        if(!Number.isFinite(input.angle)||input.angle<0||input.angle>360)throw Error('Проверьте ракурс');
        if(!previews.has(id)){
          const cache=path.join(temp,id);
          fs.mkdirSync(cache,{recursive:true});
          previews.set(id,modelFor(id).previewRenderer(cache).catch(error=>{previews.delete(id);throw error}));
        }
        const render=await previews.get(id);
        return send(200,'image/png',await render(settings,input.angle));
      }
      if(op==='preset'&&settings.light){
        const name=String(input.name||'').trim();
        if(!name||name.length>48)throw Error('Введите название до 48 символов');
        if(readPresets().some(p=>p.name.toLowerCase()===name.toLowerCase()))throw Error('Такое название уже есть');
        const {light,material}=settings;
        replace(path.join(presetsDir,randomUUID().slice(0,12)+'.json'),encode({name,light,material}));
        return json(readPresets());
      }
      if(op==='save'){
        if(busy.has(id))return json({error:'Уже идёт сборка этого объекта'},409);
        if(input.revision!==revision(id))return json({error:'Настройки изменились. Обновите страницу.'},409);
        const progress=message=>busy.set(id,message);
        progress('Сохраняем');
        try{return json(await build(id,{draft:settings,expected:input.revision,progress}))}
        finally{busy.delete(id)}
      }
      return json({error:'Неизвестная команда'},404);
    }catch(error){
      console.error(error.message);
      json({error:error.code?'Не удалось собрать объект. Проверьте Node.js и компилятор C++17.':error.message.slice(0,180)},400);
    }
  });
  app.on('close',dispose);
  app.on('listening',()=>console.log('http://127.0.0.1:'+app.address().port+base));
  return app;
}
module.exports=server;
if(require.main===module){
  const app=server();
  app.on('error',e=>{if(e.code==='EADDRINUSE')app.listen(0,'127.0.0.1');else throw e});
  app.listen(Number(process.env.PORT||5196),'127.0.0.1');
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close());
}
