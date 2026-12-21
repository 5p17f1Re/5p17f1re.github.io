import { ShaderMaterial, DoubleSide, Vector2 } from 'three';

// Camera-space softboxes. The three finishes on Beads share a broad key
// across the entire ring, in addition to the local facet reflections.
const vertexShader = `
  #ifdef GROOVED
    attribute float _groove;
  #endif
  varying vec3 vNormal, vPosition, vLocal;
  varying float g;
  void main(){
    vec4 p = vec4(position,1.);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      p = instanceMatrix*p;
      n = mat3(instanceMatrix)*n;
    #endif
    vLocal = p.xyz;
    vec4 eye = modelViewMatrix*p;
    vPosition = eye.xyz;
    vNormal = normalMatrix*n;
    #ifdef GROOVED
      g = _groove;
    #else
      g = 0.;
    #endif
    gl_Position = projectionMatrix*eye;
  }
`;

const fragmentShader = `
  varying vec3 vNormal, vPosition, vLocal;
  varying float g;
  uniform vec2 offsetLight;
  uniform bool darkStudio;
  uniform float power, size, rim, frost;
  float sq(float x){return x*x;}
  float sat(float x){return clamp(x,0.,1.);}
  float b(float x){return exp(-x*x);}
  float glow(float x){return 1./(1.+sq(x)*(1.+.7*sq(x)));}
  float card(float d,float w,float feather){
    float blur = .036+.29*sq(frost)+feather;
    return 1.-smoothstep(w-blur,w+blur,abs(d));
  }
  void main(){
    vec3 n=normalize(vNormal), view=normalize(-vPosition);
    float facing=sat(dot(n,view));
    vec3 r=reflect(-view,n);
    float x=vPosition.x/11.7, y=vPosition.y/11.7;
    vec2 uv=r.xy+vec2(.18*x+.08*y,.09*y)-vec2(.24,.26)*offsetLight;
    float u=uv.x, v=uv.y, s=size*(.8+.8*frost), t=200.;
    vec3 tint=vec3(-.7,.4,2.7);
    #if defined(RODS) || defined(DIVIDER) || defined(BEADS) || defined(SLEEVE)
      float across=x-.28*y-.35*offsetLight.x;
      float height=y-.20*offsetLight.y;
      float softbox=glow((across+.42)/(.68*s))*glow((height-.44)/(.88*s));
      float shade=smoothstep(-.42,1.03,across-.82*height);
      u+=.21*across;
      v+=.09*height-.055*across;
    #endif
    #ifdef HEART
      float f=.76+.96*frost;
      u=r.x-.37*offsetLight.x;
      v=r.y-.37*offsetLight.y;
      float key=glow((u+.13)/(.54*size))*glow((v-.12)/(.64*size));
      float strip=glow((abs(u)-.91)/(.244*size))*glow((v+.04)/(.68*size));
      float edge=glow((r.z+.69)/(.14*f));
      float top=glow((r.z+.36)/(.386*f))*smoothstep(.43,.92,v);
      float crown=glow((u-.02)/(.429*f))*glow((v-.922)/(.25*f))*glow((r.z-.155)/(.196*f));
      float flag=glow((abs(u)+.035*v-.68)/(.14*f))*smoothstep(-.7,.24,r.z);
      float horizon=glow((r.z+.23-.225*u)/(.186*f))*glow((v+.27)/(.73*f));
      float side=glow((u-.39)/(.162*f))*glow((v+.85)/(.38*f));
      crown*=1.-.97*glow(vLocal.x/1.53)*smoothstep(.43,.64,vLocal.y/6.+.179);
      t=204.+12.*v+12.*r.z+power*(42.*key+58.*strip+41.*top)
        -191.*crown-22.*flag-70.*horizon-41.*side-rim*(22.*edge+42.*glow((facing-.077)/(.085*f)));
      t=205.+(t-205.)*(1.-.62*(frost-.25));
      tint=vec3(3.,1.,-1.);
    #elif defined(LETTERS)
      t=101.+87.*n.y-49.*n.x+21.*r.z;
      tint=vec3(2.,1.,-.7);
    #elif defined(TUBERIB) || defined(TUBECORE) || defined(CHAINPEARL) || defined(CHAINWIRE)
      // Broad horizontal reflections on the four fluted sections. The smaller
      // chain links reflect the same studio at all azimuths.
      float key=glow((v-.47+.09*x)/(.32*s))*glow((x+.38)/1.28);
      float dark=glow((v+.34-.08*x)/(.115*s));
      float side=glow((u-.69+.17*v)/(.19*s));
      float edge=glow((v+.81+.08*x)/(.15*s));
      t=183.+18.*r.z+13.*v-14.*x+power*(66.*key+49.*edge*rim);
      t-=90.*dark+78.*side+57.*glow((r.z+.50-.16*u)/(.17*s))+92.*g;
      #ifdef CHAINPEARL
        t+=power*62.*glow((u+.42)/(.35*s))-56.*glow((u-.05)/(.18*s));
      #endif
      t=200.+(t-200.)*(1.12-.48*frost)-30.*glow(facing/.145);
      if(t>232.)t=232.+22.*(1.-exp((232.-t)/22.));
    #elif defined(ECHO) || defined(PHASE2)
      u=r.x-.36*offsetLight.x;
      v=-r.y+.4*offsetLight.y;
      float light=186.+14.*r.z-10.*v;
      float face=smoothstep(-.45,.1,r.z), side=1.-smoothstep(-.08,.42,r.z);
      light-=face*(146.*card(u+.075+.23*v,.052,.025)+71.*card(u-.9+.2*v,.098,.066)+56.*card(u+.96-.28*v,.18,.1));
      light-=side*(102.*card(u-.68-.28*v,.132,.065)+93.*card(u+.56+.22*v,.158,.09));
      light-=66.*card(v+.71-.14*u,.096,.13)+80.*card(v-.63+.1*u,.12,.09);
      float shine=face*(55.*card(u+.45+.26*v,.27*size,.146)+56.*card(u-.28+.15*v,.23*size,.124));
      shine+=79.*card(abs(u)-.38-.075*v,.135*size,.065)*card(v+.87,.128*size,.06)+26.*card(v+.36-.15*u,.16*size,.095);
      shine+=side*(75.*card(u+.276+.22*v,.095*size,.05)+62.*card(u-.38-.23*v,.12*size,.056));
      shine+=rim*42.*card(facing-.375,.073*size,.04);
      t=mix(198.,46.+.78*max(0.,light)+.91*power*shine,1.12-.48*frost)*(1.-.44*g);
      #ifdef PHASE2
        t+=power*(22.*glow((u+.45-.12*v)/.55)+14.*glow((u-.39)/.27))*(1.-g);
        t=mix(79.,t,smoothstep(.06,.32,facing));
      #else
        t=mix(59.,t,smoothstep(.11,.365,facing));
      #endif
    #elif defined(SLEEVE)
      float a=(g-2.)*5.21;
      float z=189.*a+2.8*sin(n.y*39.)+1.2*sin(n.x*84.);
      float grain=3.1*sin(31.3*sin(z)+5.5*sin(z*1.78))+2.2*sin(13.9*sin(z*.73)+1.4*sin(n.y*139.));
      float strip=n.y-.15*offsetLight.y;
      t=166.-25.*sq(n.y)+24.*r.z+18.*v+grain;
      t+=power*(50.*b((strip-.095)/(.35*s))+41.*b((strip-.39)/(.028*s))*sat(.5-a)+52.*b((strip+.32)/(.018*s))*sat(.8+a));
      t-=28.*sq(a)-6.*a+18.*glow((across-.38)/.32);
      if(g<1.78)t=149.+grain+31.*v+12.*r.z;
    #elif defined(BEADS)
      float face=smoothstep(-.68,.78,r.z);
      float key=glow((u+.42-.20*v)/(.46*s))*glow((v-.43)/(.61*s));
      float bounce=glow((v+.52-.18*u)/(.29*s));
      float strip=glow((u-.71+.22*v)/(.19*s))*glow((v-.07)/(.77*s));
      float flag=glow((u-.29+.18*v)/(.19*s))*glow((v-.31)/(.73*s));
      t=190.+13.*v+21.*r.z;
      t+=power*((57.+46.*softbox)*key+32.*bounce+rim*58.*strip);
      t-=face*((58.+27.*shade)*flag+38.*glow((v-.86-.08*u)/(.19*s)));
      t-=41.*glow((v+.12+.12*u)/(.12*s))*(1.-face)+72.*(g-3.)+28.*b(facing/.17);
      t=202.+(t-202.)*(1.12-.48*frost);
    #elif defined(SILVERPIN)
      u=n.x-.12*offsetLight.x;
      t=192.+28.*u+power*(66.*card(u-.08,.27,.005)+62.*card(u+.64,.12,.006));
      t-=131.*card(u+.43,.06,.01)+168.*card(u-.41,.06,.006)+87.*smoothstep(.84,1.,abs(u));
    #else
      float front=sat(.5+.8*r.z);
      t=196.+11.*v+11.*r.z;
      t-=front*((99.-34.*softbox)*b((u+.41+.16*v)/(.145*s))+(84.+32.*shade)*b((u-.49+.13*v)/(.104*s))+60.*b((u+.91-.17*v)/(.14*s)));
      t-=(1.-front)*(95.*b((v+.16+.095*u)/(.145*s))+70.*b((u+.38-.25*v)/(.127*s))+38.*b((u-.57+.14*v)/(.24*s)));
      t-=45.*b((v+.68-.105*u)/(.11*s));
      float key=(46.+37.*softbox)*b((u+.19-.17*v)/(.34*s))+38.*b((v-.52+.14*u)/(.31*s));
      float edge=73.*b((u-.79+.09*v)/(.14*s))+44.*b((v+.42+.08*u)/(.15*s))+61.*b((u+.77+.2*v)/(.11*s));
      t=207.+(t+power*(key+rim*edge)-207.)*(1.12-.48*frost);
      t-=78.*g+55.*b(facing/.21);
    #endif
    #if defined(RODS) || defined(DIVIDER) || defined(BEADS) || defined(SLEEVE)
      t+=power*26.*softbox-32.*shade+7.*height;
      if(t>230.)t=230.+24.*(1.-exp((230.-t)/24.));
    #endif
    if(darkStudio){
      // Black cyclorama, a high left key, a narrow return on the right
      // and two strip lights behind the object at grazing angles.
      vec2 dir=r.xy-vec2(.31,.25)*offsetLight;
      float panel=glow((dir.x+.32-.21*dir.y)/(.46*s))*glow((dir.y-.43)/(.61*s));
      float line=glow((dir.x-.74+.13*dir.y)/(.086*s))*glow((dir.y+.08)/.82);
      float contour=glow((facing-.23)/(.115*s))*(.45+.55*abs(n.x));
      float overhead=glow((dir.y-.84-.08*dir.x)/(.13*s))*glow((dir.x+.14)/.82);
      float back=glow((r.z+.52+.1*dir.y)/(.138*s))*smoothstep(.15,.83,abs(dir.x));
      float luminance=sat(t/255.);
      float lighting=panel*121.+line*159.+overhead*96.+rim*(contour*127.+back*109.);
      #ifdef LETTERS
        t=12.+.46*t;
      #else
        // Retain occlusion in grooves and the fine satin finish inside Beads.
        t=10.+luminance*36.+64.*sq(sq(luminance))
          +power*lighting*(.34+.66*luminance)*(.83+.17*r.z);
        #ifdef SLEEVE
          t=.66*t+grain;
        #endif
        if(t>219.)t=219.+35.*(1.-exp((219.-t)/35.));
      #endif
    }
    t=clamp(t,darkStudio?8.:25.,254.);
    gl_FragColor=vec4((vec3(t)+tint*(1.-sq(t/255.)))/255.,1.);
  }
`;

export function metalMaterial(name,grooved){
  const letters=name==='YES'||name==='NO';
  const defines={[letters?'LETTERS':name.toUpperCase()]:1};
  if(grooved)defines.GROOVED=1;
  return new ShaderMaterial({
    vertexShader,fragmentShader,defines,
    ...(letters?{side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}:{}),
    uniforms:{darkStudio:{value:false},power:{value:1},size:{value:1},rim:{value:1},frost:{value:.25},offsetLight:{value:new Vector2()}}
  });
}
export function updateMetal(material,settings){
  const {light,material:{frost}}=settings;
  const u=material.uniforms;
  u.power.value=light.power/100;
  u.size.value=light.size/100;
  u.rim.value=light.rim/100;
  u.frost.value=frost/100;
  u.offsetLight.value.set(light.lightX/100,light.lightY/100);
}
