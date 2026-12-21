/* Orthographic software renderer. Studio reflections are evaluated per
   fragment on the actual mesh. No photo is projected onto the object. */
function makeStudio(mesh) {
  const {pos,normal,ao,faces,parts}=mesh;
  const xyz=new Float32Array(pos.length),norm=new Float32Array(pos.length);
  const rad=Math.PI/180;
  const clamp=x=>Math.max(0,Math.min(x,1));
  function step(a,b,t){const f=clamp((t-a)/(b-a));return f*f*(3-2*f)}
  const window=(a,b,u,d)=>step(a-d,a+d,u)*(1-step(b-d,b+d,u));
  // Light tent with a white sweep, large diffuse panels and two negative
  // fill cards. The rounded shoulders reflect broader light than the pin.
  function reflection(x,y,z,body) {
    const u=x-.085*y, v=y+.07*x, b=body?1:.5;
    let c=194+14*z+6*y-7*x;
    c+=39*step(-.28,.84,z);
    c+=18*step(-.16,.52,-v);
    c+=24*window(-.84,-.36,u,.09*b)*step(-.48,.76,z);
    c-=46*window(-.97,-.79,u,.17*b)*step(-.16,.5,z);
    c-=58*window(-.82,-.73,u,.045*b)*step(-.17,.77,z);
    c+=20*window(.15,.55,u,.11*b)*step(-.55,.59,z);
    c-=47*window(.60,.96,u,.20*b)*step(-.22,.64,z);
    c-=(body?69:108)*window(.655,.75,u,.07*b)*step(.03,.61,z);
    c+=39*window(.83,.96,u,.052*b)*step(-.42,.5,z);
    c-=68*window(-.70,-.42,z,.14*b)*step(.29,.83,x);
    c-=91*window(-.81,-.65,z,.087*b)*step(.03,.75,-x);
    c+=49*window(-.55,-.11,z,.13*b);
    c-=51*window(-1,-.925,z,.045*b);
    c+=26*step(.22,.82,v);
    c-=37*window(.61,.80,v,.15*b)*step(.1,.78,-z);
    c-=45*window(-.73,-.56,v,.075*b)*step(.05,.76,-z);
    c+=12*window(-.27,.45,x+.34*y,.25)*step(.19,.89,y);
    // Soft compression at the top end preserves detail in silver highlights.
    if(c>237)c=237+17*(1-Math.exp(-(c-237)/20));
    return Math.max(19,Math.min(255,c));
  }
  // Precompute a reflection lookup table from view-space normals.
  const extent=560,stride=extent*2+1;
  const mats=[new Uint8Array(stride*stride),new Uint8Array(stride*stride),new Uint8Array(stride*stride)];
  for(let j=0;j<stride;j++) for(let i=0;i<stride;i++) {
    const x=(i-extent)/extent,y=(j-extent)/extent,z=Math.sqrt(Math.max(0,1-x*x-y*y));
    const a=2*z*x,b=2*z*y,c=2*z*z-1;
    const value=reflection(a,b,c,false);
    mats[0][j*stride+i]=value;
    mats[1][j*stride+i]=reflection(a,b,c,true);
    // Flat sides of the raised band see a wide, diffused front card.
    const soft=step(.02,.42,c);
    const horizontal=window(-.84,.77,a,.25);
    const strip=75*window(.874,.932,a-.04*b,.032)*step(.18,.36,c);
    const front=219-12*a+18*c+10*b+10*window(-.65,.17,a+.18*b,.20);
    const bounce=47*window(-.37,-.27,b-.11*a,.038);
    const polish=value+(front-value)*soft*horizontal*.93;
    mats[2][j*stride+i]=Math.min(255,Math.max(14,polish-strip-bounce*soft*horizontal*.33));
  }
  let depth=new Float32Array(0), pixels;
  return function render(w,h,zoom,yaw,roll=0,pitch=16,shiftX=0,shiftY=0,spin=0) {
    if(depth.length!==w*h){
      depth=new Float32Array(w*h);pixels=new Uint8ClampedArray(w*h*4);
    }
    depth.fill(-Infinity);pixels.fill(0);
    const ca=Math.cos(yaw*rad),sa=Math.sin(yaw*rad);
    const cb=Math.cos(roll*rad),sb=Math.sin(roll*rad);
    const cc=Math.cos(pitch*rad),sc=Math.sin(pitch*rad);
    const cd=Math.cos(spin*rad),sd=Math.sin(spin*rad);
    function rotate(input,out,scale,tx,ty){
      for(let j=0;j<input.length;j+=3){
        const x=cd*input[j]+sd*input[j+2],z0=cd*input[j+2]-sd*input[j];
        const y0=input[j+1]+(input===pos?19.16:0);
        const y=cc*y0-sc*z0,z=cc*z0+sc*y0;
        const horiz=cb*x-sb*y;
        out[j]=(ca*horiz+sa*z)*scale+tx;
        out[j+1]=(sb*x+cb*y)*scale+ty;
        out[j+2]=(ca*z-sa*horiz);
      }
    }
    rotate(pos,xyz,zoom,(w-1)/2+shiftX,(h-1)/2-shiftY);
    rotate(normal,norm,1,0,0);
    const end=parts[1].start;
    for(let i=0;i<faces.length;i+=3) {
      const a=3*faces[i], b=3*faces[i+1], c=3*faces[i+2];
      const x=xyz[a],y=xyz[a+1],z=xyz[a+2];
      const ux=xyz[b]-x,uy=xyz[b+1]-y,vx=xyz[c]-x,vy=xyz[c+1]-y;
      const det=ux*vy-uy*vx;
      if(det<1e-8)continue;
      const minX=Math.max(Math.ceil(x+Math.min(0,ux,vx)),0),maxX=Math.min(Math.floor(x+Math.max(0,ux,vx)),w-1);
      const minY=Math.max(Math.ceil(y+Math.min(0,uy,vy)),0),maxY=Math.min(Math.floor(y+Math.max(0,uy,vy)),h-1);
      const m=i<end?mats[1]:(i>=parts[2].start&&i<parts[3].start?mats[2]:mats[0]);
      for(let py=minY;py<=maxY;py++)for(let px=minX;px<=maxX;px++){
        const s=((px-x)*vy-(py-y)*vx)/det;
        if(s<-.00001||s>1.00001)continue;
        const t=((py-y)*ux-(px-x)*uy)/det, r=1-s-t;
        if(t<-.00001||r<-.00001)continue;
        const f=(h-py-1)*w+px;
        const zv=r*z+s*xyz[b+2]+t*xyz[c+2];
        if(zv<=depth[f])continue;
        depth[f]=zv;
        const nx=r*norm[a]+s*norm[b]+t*norm[c],ny=r*norm[a+1]+s*norm[b+1]+t*norm[c+1],nz=r*norm[a+2]+s*norm[b+2]+t*norm[c+2];
        const len=extent/Math.sqrt(nx*nx+ny*ny+nz*nz);
        const ambient=(ao[faces[i]]*r+ao[faces[i+1]]*s+ao[faces[i+2]]*t);
        let luminance=m[Math.round(ny*len+extent)*stride+Math.round(nx*len+extent)]*ambient;
        if(m===mats[2]&&ambient<.998) {
          const wall=4*Math.min(1,(1-ambient)/.265)*Math.max(0,1-(1-ambient)/.265);
          luminance+=wall*(nx*-.22+ny*.97-.18)*117;
        }
        pixels[f*4]=luminance*.998;
        pixels[f*4+1]=luminance;
        pixels[f*4+2]=luminance*1.006;
        pixels[f*4+3]=255;
      }
    }
    return pixels;
  }
}
if(typeof module!=='undefined') module.exports=makeStudio;
