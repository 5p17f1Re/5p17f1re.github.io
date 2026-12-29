// Build navigation LODs from the uncompressed Blender exports. Preserve
// instancing, polished normals, groove weights and the original millimetre scale.
// Meshopt runs at build time only. The output is ordinary glTF 2.0.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

function thumbnail(file,opt){
  const length=file.readUInt32LE(12);
  const doc=JSON.parse(file.subarray(20,20+length));
  const bin=file.subarray(28+length);
  // export-glb.py writes one tightly packed accessor per view.
  const chunks=doc.bufferViews.map(v=>bin.subarray(v.byteOffset,v.byteOffset+v.byteLength));
  function read(i){
    const a=doc.accessors[i],v=doc.bufferViews[a.bufferView];
    assert(!v.byteStride&&!a.byteOffset&&!a.sparse&&v.buffer===0);
    const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
    const chunk=chunks[a.bufferView];
    return new Type(chunk.buffer,chunk.byteOffset,chunk.length/Type.BYTES_PER_ELEMENT);
  }
  function write(i,values,stride){
    const a=doc.accessors[i];
    a.count=values.length/stride;
    chunks[a.bufferView]=Buffer.from(values.buffer,values.byteOffset,values.byteLength);
    if(a.min){
      for(let k=0;k<stride;k++){
        let lo=Infinity,hi=-Infinity;
        for(let j=k;j<values.length;j+=stride){
          lo=Math.min(lo,values[j]);hi=Math.max(hi,values[j]);
        }
        a.min[k]=lo;a.max[k]=hi;
      }
    }
  }
  let before=0,after=0;
  for(const node of doc.nodes){
    const instances=node.extensions?.EXT_mesh_gpu_instancing?.attributes.TRANSLATION;
    const copies=instances==null?1:doc.accessors[instances].count;
    for(const {attributes:attrs,indices} of doc.meshes[node.mesh].primitives){
      const pos=read(attrs.POSITION),normal=read(attrs.NORMAL),idx=read(indices);
      const groove=attrs._GROOVE==null?null:read(attrs._GROOVE);
      const weights=[.04,.04,.04];
      let attrib=normal;
      if(groove){
        weights.push(.06);
        attrib=new Float32Array(groove.length*4);
        for(let i=0;i<groove.length;i++){
          attrib.set(normal.subarray(i*3,i*3+3),i*4);
          attrib[i*4+3]=groove[i];
        }
      }
      // A bead spans only a few pixels. Keep the engraved lettering intact.
      const small=copies>8;
      const ratio=small ? .4 : .32;
      const target=3*Math.floor(idx.length/3*ratio);
      const [triangles]=/^(YES|NO)$/.test(node.name)?[idx]:opt.simplifyWithAttributes(
        idx,pos,3,attrib,weights.length,weights,null,target,small ? .025 : .0025);
      before+=idx.length/3*copies;
      after+=triangles.length/3*copies;
      const [remap,count]=opt.compactMesh(triangles);
      for(const i of Object.values(attrs)){
        const src=read(i),stride=src.length/(pos.length/3);
        const dst=new Float32Array(count*stride);
        for(let j=0;j<remap.length;j++){
          if(remap[j]<count)dst.set(src.subarray(j*stride,(j+1)*stride),remap[j]*stride);
        }
        write(i,dst,stride);
      }
      write(indices,triangles,1);
    }
  }
  let size=0;
  doc.bufferViews.forEach((v,i)=>{
    v.byteOffset=size;v.byteLength=chunks[i].length;
    size+=(v.byteLength+3)&~3;
  });
  doc.buffers[0].byteLength=size;
  const json=Buffer.from(JSON.stringify(doc));
  const padded=(json.length+3)&~3;
  const output=Buffer.alloc(28+padded+size);
  file.copy(output,0,0,20);
  output.writeUInt32LE(output.length,8);
  output.writeUInt32LE(padded,12);
  json.copy(output,20);
  output.fill(32,20+json.length,20+padded);
  output.writeUInt32LE(size,20+padded);
  output.write('BIN\0',24+padded);
  chunks.forEach((chunk,i)=>chunk.copy(output,28+padded+doc.bufferViews[i].byteOffset));
  return {output,before,after};
}

module.exports=async function thumbnails(dir){
  const {MeshoptSimplifier:opt}=await import('three/addons/libs/meshopt_simplifier.module.js');
  await opt.ready;
  const out=path.join(dir,'nav');
  fs.mkdirSync(out,{recursive:true});
  for(const filename of fs.readdirSync(dir).filter(name=>name.endsWith('.glb'))){
    const file=fs.readFileSync(path.join(dir,filename));
    const {output,before,after}=thumbnail(file,opt);
    fs.writeFileSync(path.join(out,filename),output);
    console.log(filename,before,'→',after,'triangles,',file.length,'→',output.length,'bytes');
  }
};
