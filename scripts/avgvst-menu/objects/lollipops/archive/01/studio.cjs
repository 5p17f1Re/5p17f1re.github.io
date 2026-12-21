/* Orthographic software renderer. Studio reflections are evaluated per
   fragment on the actual mesh. No photo is projected onto the object. */
function makeStudio(mesh) {
  const {pos,normal,ao,faces,parts}=mesh;
  const xyz=new Float32Array(pos.length),norm=new Float32Array(pos.length);
  const rad=Math.PI/180;
  const clamp=x=>Math.max(0,Math.min(x,1));
  function step(a,b,t){const f=clamp((t-a)/(b-a));return f*f*(3-2*f)}
  const window=(a,b,u,d)=>step(a-d,a+d,u)*(1-step(b-d,b+d,u));
  function reflection(x,y,z) {
    // Tall cards, a strip softbox above, and white sweep below the subject.
    const u=x-.21*y, v=y+.09*x;
    let c=192+18*y-12*x+18*z;
    c+=26*step(-.2,.96,z);
    c-=92*window(-.45,-.29,x-.58*y,.042)*step(.38,.93,z);
    c-=39*window(.21,.32,x+.16*y,.05)*step(.68,.92,z);
    c-=60*window(-.95,-.70,u,.16)*step(-.15,.86,z);
    c-=111*window(-.745,-.68,u,.048)*step(.1,.83,z);
    c+=35*window(-.61,-.36,u,.075)*step(-.32,.56,z);
    c-=185*window(.46,.555,u,.037)*step(.24,.57,z);
    c-=55*window(.54,.91,u,.09)*step(-.05,.75,z);
    c+=52*window(.71,.93,u,.045)*step(-.3,.46,z);
    c-=128*window(-.58,-.34,z,.092)*step(.03,.72,x);
    c-=129*window(-.74,-.62,z,.068)*step(-.25,.78,-x);
    c+=50*window(-.36,-.09,z,.065);
    c-=62*window(-.95,-.86,z,.025);
    c+=29*step(.22,.7,v);
    c-=99*window(.63,.77,v,.055)*step(.1,.75,-z);
    c+=24*step(.32,.68,-v);
    c-=49*window(-.63,-.52,v,.065)*step(.09,.86,-z);
    return Math.max(19,Math.min(255,c));
  }
  // Precompute a reflection lookup table from view-space normals.
  const extent=480,stride=extent*2+1;
  const mats=[new Uint8Array(stride*stride),new Uint8Array(stride*stride)];
  for(let j=0;j<stride;j++) for(let i=0;i<stride;i++) {
    const x=(i-extent)/extent,y=(j-extent)/extent,z=Math.sqrt(Math.max(0,1-x*x-y*y));
    const a=2*z*x,b=2*z*y,c=2*z*z-1;
    const value=reflection(a,b,c);
    mats[0][j*stride+i]=value;
    mats[1][j*stride+i]=216+(value-216)*.72;
  }
  let depth=new Float32Array(0), pixels;
  return function render(w,h,zoom,yaw,roll=-36.22,pitch=-12,shiftX=0,shiftY=0,spin=0) {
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
        const y=cc*input[j+1]-sc*z0,z=cc*z0+sc*input[j+1];
        const horiz=cb*x-sb*y;
        out[j]=(ca*horiz+sa*z)*scale+tx;
        out[j+1]=(sb*x+cb*y)*scale+ty;
        out[j+2]=(ca*z-sa*horiz);
      }
    }
    rotate(pos,xyz,zoom,w/2+shiftX,h/2-shiftY);
    rotate(normal,norm,1,0,0);
    const end=parts[3].start;
    for(let i=0;i<faces.length;i+=3) {
      const a=3*faces[i], b=3*faces[i+1], c=3*faces[i+2];
      const x=xyz[a],y=xyz[a+1],z=xyz[a+2];
      const ux=xyz[b]-x,uy=xyz[b+1]-y,vx=xyz[c]-x,vy=xyz[c+1]-y;
      const det=ux*vy-uy*vx;
      if(det<1e-8)continue;
      const minX=Math.max(Math.ceil(x+Math.min(0,ux,vx)),0),maxX=Math.min(Math.floor(x+Math.max(0,ux,vx)),w-1);
      const minY=Math.max(Math.ceil(y+Math.min(0,uy,vy)),0),maxY=Math.min(Math.floor(y+Math.max(0,uy,vy)),h-1);
      const m=mats[+(i<end)];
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
        const luminance=m[Math.round(ny*len+extent)*stride+Math.round(nx*len+extent)]*
          (ao[faces[i]]*r+ao[faces[i+1]]*s+ao[faces[i+2]]*t);
        pixels[f*4]=luminance*.993;
        pixels[f*4+1]=luminance;
        pixels[f*4+2]=luminance*1.012;
        pixels[f*4+3]=255;
      }
    }
    return pixels;
  }
}
if(typeof module!=='undefined') module.exports=makeStudio;
