/* AVGVST, Lollipops. Millimetres. Y up, Z forward. The same geometry
   is used for the turntable frames, the large viewer and the GLB. */
function makePendant(mark) {
  const tau = 2 * Math.PI, sin = Math.sin, cos = Math.cos, sqrt = Math.sqrt;
  const pos = [], normal = [], faces = [], light = [], parts = [];
  function part(name) { parts.push({name, start: faces.length}) }
  function v(x,y,z,nx,ny,nz,ao=1) {
    const length = Math.hypot(nx,ny,nz);
    pos.push(x,y,z);
    normal.push(nx/length,ny/length,nz/length);
    light.push(ao);
    return light.length-1;
  }
  function join(a,b,flip=false) {
    for(let i=1;i<a.length;i++) {
      const l=a[i-1],r=a[i],u=b[i-1],w=b[i];
      if(flip) faces.push(l,u,r, r,u,w);
      else faces.push(l,r,u, r,w,u);
    }
  }
  function lathe(profile,segments=96,cy=0) {
    let prev;
    for(const [y,r,nr,ny,ao] of profile) {
      const row=[];
      for(let j=0;j<=segments;j++) {
        const a=tau*j/segments;
        row.push(v(r*sin(a),cy+y,r*cos(a),nr*sin(a),ny,nr*cos(a),ao));
      }
      if(prev) join(prev,row);
      prev=row;
    }
  }
  // Caps and shallow shoulders where they meet the raised equator.
  part('Lollipop');
  const R=5.84, center=-19.16;
  for(const sign of [-1,1]) {
    const profile=[];
    const bound=Math.acos(1.47/R);
    for(let j=0;j<=46;j++){
      const a=bound*j/46, r=R*sin(a), y=R*cos(a);
      let ao=1-.33*Math.exp(-(y-1.47)*3.45);
      if(sign===1) ao*=1-.56*Math.exp(-Math.max(0,r-.87)*2.8);
      profile.push([y*sign,r,sin(a),cos(a)*sign,ao]);
    }
    lathe(sign===1?profile.reverse():profile,176,center);
  }
  // Rounded bead at both edges of the engraved band.
  part('Rolled edges');
  const edge=[[1.246,5.94,1,.05,1],[1.27,5.95,1,.065,1],[1.40,5.94,1,.13,1],
    [1.50,5.91,.88,.48,1],[1.57,5.85,.56,.83,.97],[1.596,5.78,.07,1,.91],
    [1.59,5.709,-.3,.96,.78],[1.56,5.66,-.81,.59,.65],[1.51,5.60,-.94,.37,.52]];
  for(const s of [-1,1]) {
    const p=edge.map(([y,r,n,ny,l])=>[s*y,r,n,s*ny,l]);
    lathe(s>0?p:p.reverse(),128,center);
  }
  part('Inscribed belt');
  // Normal and displacement samples come from the original vector wordmark.
  const W=mark.w,H=mark.h,side=1.27,arc=1.54;
  const dx=arc*5.99/W,dy=2*side/H;
  const read=(x,y)=>(x>=0&&x<W&&y>=0&&y<H?mark.mask[y*W+x]:0)/255;
  let previous;
  for(let i=0;i<=H;i++) {
    const bandRow=[];
    const h=(i/H*2-1)*side;
    for(let j=0;j<=W+78;j++) {
      const outerIndex=j-W;
      const a=j<=W?(j/W-.5)*arc:
        outerIndex===13?tau/4:outerIndex===65?tau*.75:arc/2+outerIndex*(tau-arc)/78;
      const engraving=read(j,i),rr=6-.05*(h/side)**2-.064*engraving;
      const tangent=.064*(read(j+1,i)-read(j-1,i))/(2*dx);
      const vertical=.1*h/(side*side)+.064*(read(j,i+1)-read(j,i-1))/(2*dy);
      bandRow.push(v(rr*sin(a),center+h,rr*cos(a),sin(a)+tangent*cos(a),vertical,
        cos(a)-tangent*sin(a),1-.265*engraving));
    }
    if(previous) join(previous,bandRow);
    previous=bandRow;
  }
  // Cylindrical pin with a through-hole for the loose ring.
  part('Pin and eye');
  const radius=.83,eye=19.19,bore=.55;
  lathe([[-13.55,1.04,1,0,.53],[-13.35,.96,.75,.66,.72],
     [-13.29,.87,.96,.29,.80],[-13.15,.83,1,0,.92],[-12.6,.83,1,0,1],[eye-1.1,.83,1,0,1]],64);
  const midAngle=Math.asin(bore/radius);
  for(const side of [-1,1]){
    let prev;
    for(let j=0;j<=64;j++){
      const t=(j/64-.5)*Math.PI;
      const z=sin(t)*bore,x=side*sqrt(radius*radius-z*z);
      const d=cos(t)*bore;
      const row=[v(x,eye-1.1,z,x,0,z),v(x,eye-d,z,x,0,z,.68),
        v(x,eye+d,z,x,0,z,.68),v(x,eye+.82,z,x,0,z)];
      if(prev) {
        join(prev.slice(0,2),row.slice(0,2),side<0);
        join(prev.slice(2),row.slice(2),side<0);
      }
      prev=row;
    }
    prev=null;
    for(let j=0;j<=32;j++) {
      const a=(j/32-.5)*(Math.PI-2*midAngle)+(side<0?Math.PI:0);
      const x=radius*sin(a),z=radius*cos(a);
      const row=[v(x,eye-1.1,z,x,0,z),v(x,eye,z,x,0,z,.98),v(x,eye+.82,z,x,0,z)];
      if(prev) join(prev,row,true);
      prev=row;
    }
  }
  let prev;
  for(let j=0;j<=128;j++) {
    const t=j/128*tau, z=sin(t)*bore, h=cos(t)*bore,x=sqrt(radius*radius-z*z);
    const row=[v(-x,eye+h,z,0,-h,-z,.58),v(x,eye+h,z,0,-h,-z,.58)];
    if(prev) join(prev,row);
    prev=row;
  }
  const cap=[];
  for(let j=0;j<=10;j++){
    const a=j/10*Math.PI*.5;
    cap.push([eye+.82+.41*sin(a),.42+.41*cos(a),cos(a),sin(a)]);
  }
  lathe([...cap,[eye+1.23,0,0,1]],64);
  part('Jump ring');
  const ringR=2.69,wire=.415;
  prev=null;
  for(let j=0;j<=112;j++){
    const a=j/112*tau, row=[];
    for(let k=0;k<=24;k++){
      const b=k/24*tau, r=ringR+wire*cos(b);
      row.push(v(sin(a)*r,25-wire-ringR+cos(a)*r,wire*sin(b),
        sin(a)*cos(b),cos(a)*cos(b),sin(b),
        (1-.18*Math.max(0,-cos(b)))*(1-.35*Math.exp(-Math.abs(a-Math.PI)*5))));
    }
    if(prev) join(prev,row);
    prev=row;
  }
  // Check winding against the analytic vertex normals before export.
  const indices=[];
  for(let k=0;k<faces.length;k+=3) {
    let a=faces[k],b=faces[k+1],c=faces[k+2];
    const ax=pos[3*b]-pos[3*a],ay=pos[3*b+1]-pos[3*a+1],az=pos[3*b+2]-pos[3*a+2];
    const bx=pos[3*c]-pos[3*a],by=pos[3*c+1]-pos[3*a+1],bz=pos[3*c+2]-pos[3*a+2];
    const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx;
    if(x*normal[3*a]+y*normal[3*a+1]+z*normal[3*a+2]<0) indices.push(a,c,b);
    else indices.push(a,b,c);
  }
  if(light.length>65535) throw Error('Index range exceeded');
  return {pos:new Float32Array(pos),normal:new Float32Array(normal),ao:new Float32Array(light),
          faces:new Uint16Array(indices),parts};
}
if(typeof module!=='undefined') module.exports=makePendant;
