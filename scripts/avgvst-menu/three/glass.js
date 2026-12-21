import {ShaderMaterial, Vector2, Vector4} from 'three';

// The same seven sRGB stops as the offline light field. Keep these out of
// Three's linear colour conversion, since this shader writes display RGB.
const stops = {
  white:  [0x47434a, 0x858289, 0xadaeb4, 0xcacbd0, 0xe6e5e5, 0xf5f4f2, 0xfffefa],
  yellow: [0x784210, 0xb47a17, 0xdda820, 0xffd539, 0xffe472, 0xfff5ad, 0xfffce1],
  amber:  [0x5f2512, 0xaa501d, 0xd98a39, 0xffbf61, 0xffd695, 0xfff0c1, 0xfff8e0],
  rose:   [0x783446, 0xae5972, 0xcf8fa4, 0xe7afc6, 0xf0cadd, 0xffe1f1, 0xfff4f9],
  mint:   [0x023e32, 0x006446, 0x0c9d6d, 0x34c788, 0x76e6b3, 0xaffad5, 0xe1ffea],
};
const colours = Object.fromEntries(Object.entries(stops).map(([name, row]) => [
  name, Float32Array.from(row.flatMap(c => [c >> 16, (c >> 8) & 255, c & 255]), v => v / 255)
]));

const vertexShader = /* glsl */ `
  varying vec3 vSurface, vLocal, vNormal;
  void main() {
    // All ray distances below are in units of the 6 mm glass radius.
    vLocal = position / 6.0;
    vSurface = mat3(modelMatrix) * vLocal;
    vNormal = mat3(modelMatrix) * normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vSurface, vLocal, vNormal;
  uniform vec3 uPalette[7];
  uniform bool darkStudio;
  uniform vec4 uBox;      // position, power, size
  uniform vec4 uFinish;   // rim, transparency, frost, saturation
  uniform vec2 uPin;      // radius, top
  uniform vec2 uSpin;     // cos, sin

  float sq(float x) { return x*x; }
  float bell(float x) { return 1.0/(1.0+x*x*(1.0+.55*x*x)); }
  float strip(float a, float b, float x, float softness) {
    return smoothstep(a-softness,a+softness,x) * (1.0-smoothstep(b-softness,b+softness,x));
  }

  // Intersect the refracted view ray with the internal pin. Its exposed
  // continuation below the sphere is the separate SilverPin mesh.
  float embeddedPin(vec3 p, vec3 ray, float cloud, float arc, float rot, float veins,
                    inout float light) {
    if (p.y >= -.336) return 0.0;
    vec2 d = ray.xz;
    float inv = 1.0/max(.001,dot(d,d));
    float mid = -dot(p.xz,d)*inv;
    vec2 nearAxis = p.xz + mid*d;
    float distanceToAxis = length(nearAxis);
    if (distanceToAxis >= uPin.x + .022) return 0.0;
    float hit = mid - sqrt(max(0.0,(sq(uPin.x)-sq(distanceToAxis))*inv));
    vec3 shaft = p + hit*ray;
    float blur = .006 + .016*uFinish.z;
    float coverage = (1.0-smoothstep(uPin.x-blur,uPin.x+blur,distanceToAxis))
                   * (1.0-smoothstep(uPin.y-blur,uPin.y+blur,shaft.y))
                   * smoothstep(-.02,.04,hit) * smoothstep(.336,.399,-p.y);
    float nx = shaft.x / uPin.x;
    float mirror = 200.0 + 28.0*nx + 48.0*strip(-.32,.38,nx,.085)
                 + 57.0*strip(-.75,-.53,nx,.12) - 131.0*strip(-.49,-.375,nx,.095)
                 - 168.0*strip(.35,.47,nx,.10) - 87.0*bell((abs(nx)-.94)/.08);
    float depth = smoothstep(-.98,-.44,shaft.y);
    float core = bell((p.x+.019)/.108);
    float shade = 152.0 + core*43.0 + (mirror-171.0)*(.46-.28*depth) + 5.0*depth
                - 32.0*bell((shaft.y-uPin.y)/.048) - 35.0*bell((shaft.y+.907)/.05)
                + 16.0*cloud + 23.0*bell((shaft.y+.6)/.087)*core;
    float stem = 116.0 + (shade-170.0)*.77 + 5.0*rot + 15.0*veins
               - 35.0*bell((p.y+.397)/.032) - 26.0*bell((p.y+.55)/.047)
               + 43.0*bell((p.x+.69*uPin.x)/.032) - 31.0*bell((p.x-.81*uPin.x)/.024);
    light = mix(light,stem,coverage*(.76-.34*bell(arc/.067)));
    return coverage;
  }

  void main() {
    vec3 p = vSurface, q = vLocal;
    float x = p.x, y = p.y;
    float veins = sin(5.0*q.x+2.7*q.z+.9*q.y)*sin(2.4*q.z-3.1*q.y);
    float cloud = sin(3.2*q.x-1.6*q.y+2.3*q.z+.61*veins);
    float rot = sin(q.x*3.1+q.y*2.7-q.z*1.1);
    mat2 spin = mat2(uSpin.x,-uSpin.y,uSpin.y,uSpin.x);
    vec3 ripple = vec3(.024*cos(5.2*q.x+2.3*q.y+q.z),.017*veins,.018*cloud);
    ripple.xz = spin*ripple.xz;
    vec3 n = normalize(vNormal+ripple);
    vec3 incident = normalize(6.0*p-cameraPosition);
    vec3 ray = refract(incident,n,1.0/1.48);

    // One analytic rear intersection, with the ground glass softening
    // caustics. No back-face render, scene colour copy or transmission pass.
    vec3 rear = p - 2.0*dot(p,ray)*ray;
    vec3 exitRay = refract(ray,-normalize(rear),1.48);
    vec2 localRear = rear.xz*spin;
    float caustic = sin(localRear.x*6.4+localRear.y*3.1+.63*rear.y)
                  * sin(localRear.y*4.6-rear.y*3.3);
    vec2 wall = exitRay.xy + vec2(.11,-.10)*exitRay.yx;
    float optical = 231.0 + 9.0*wall.y + 14.0*rear.y + 26.0*caustic + 12.0*cloud
                  - 111.0*strip(-.78,-.46,wall.x,.15)*(1.0-smoothstep(-.26,.58,wall.y))
                  - 88.0*strip(.50,.83,wall.x,.17)*(1.0-smoothstep(-.10,.64,wall.y))
                  + 65.0*bell((wall.y+.63)/.2) - 72.0*smoothstep(-.7,-.06,exitRay.z);
    float radial = dot(p,normalize(cameraPosition));
    float band = 1.0-smoothstep(.257,.317,abs(y));
    float base = 1.0-smoothstep(-.69,-.30,y);
    float clarity = max(band,smoothstep(.336,.399,abs(y)));
    float light = 146.0 + clamp((optical-201.0)*.35,-38.0,28.0)*mix(.08,1.0,clarity)
                + 17.0*veins + 8.0*cloud + 9.0*rot + 7.0*y + 17.0*base
                + 16.0*band + 21.0*bell((x+.46+.081*rot)/.32)
                - 38.0*bell((x-.59-.035*rot)/.193)*bell((y-.095)/.61)
                - 40.0*bell((radial-.34)/.155) + 21.0*bell(radial/.21);
    float arc = y+.775-.36*x*x-.38*sq(x*x)-.094*x-.033*rot;
    light -= (81.0+24.0*x+16.0*cloud)*bell(arc/.045)*(1.0-smoothstep(-.44,-.227,y));
    light -= 21.0*bell((arc-.063)/.11)*(1.0-smoothstep(-.40,-.25,y));
    light += 27.0*bell((arc+.083)/.035)*(1.0-smoothstep(-.41,-.25,y));
    light -= 82.0*bell((y+.278+.011*veins)/.021)+37.0*bell((y-.287)/.017);
    light += 29.0*bell((y-.265)/.018)+19.0*bell((y+.249)/.013);
    light -= 26.0*bell((y-.327)/.027);
    light += 17.0*bell((x-.103-.043*veins)/.115)*bell((y-.022)/.414)
           - 18.0*bell((x+.139-.038*veins)/.088)*bell((y+.173)/.29);
    float pin = embeddedPin(p,ray,cloud,arc,rot,veins,light);
    light -= 29.0*bell((x-.005)/.099)*bell((y+.208-.009*rot)/.056);

    // Fixed studio boxes, reflected by the front surface and the rounded lip.
    float sky = y-uBox.y;
    float px = x-.47-uBox.x+.43*(sky-.52)+.18*sq(sky-.6)-.045*veins;
    float size = uBox.w;
    float key = .95*bell(px/(.16*size))*strip(.356,.845,sky,.106*size)
              + .21*bell(px/(.302*size))*bell((sky-.64)/.304);
    float white = .17*bell((x+.411+.038*cloud)/.19)*bell((y-.49)/.29)
                + key*smoothstep(.274,.364,y)+.67*bell((x-.51-.046*rot+.08*y)/.139)*band;
    vec3 bounce = reflect(incident,n);
    white += smoothstep(.31,.44,y)*(
        .98*bell((radial-.46-.017*cloud)/.068)*strip(-.16,.64,x,.104)*smoothstep(.48,.72,y)
      + .57*bell((bounce.x+.14)/.19)*bell((bounce.z+.17)/.16)
      + .87*bell((radial-.315+.013*veins)/.043)*strip(-.54,.018,x,.075)*smoothstep(.65,.83,y));
    white += .91*bell((x+.394-.054*rot+.77*(y-.781))/.054)*bell((y-.781)/.058)
           + .96*bell((x+.292-.037*rot+.73*(y-.838))/.021)*bell((y-.838)/.023)
           + .78*bell((x+.677-.013*cloud-.53*(y-.5))/.036)*bell((y-.56)/.17)
           + .69*bell((x+.846+.016*veins)/.054)*band+.76*bell((x-.863-.013*cloud)/.035)*band
           + .64*bell((x-.177-.071*rot)/.037)*bell((y-.028)/.172);
    float lip = y-.294+.003*veins;
    float seam = strip(-.92,.76,x,.14)*(.38+.49*bell((x+.39+.11*rot)/.26)+.11*rot);
    white += uFinish.x*(seam*(.98*bell(lip/.011)+.38*bell(lip/.036))
           + .72*bell((lip+.007)/.017)*bell((x-.51+.12*rot)/.139)
           + .86*bell(lip/.014)*bell((x+.52+.057*cloud)/.138)
           + .83*bell((y+.253+.004*veins)/.010)*(.72+.28*rot));
    white += .91*bell((arc+.062)/.017)*bell((x+.47-.084*rot)/.196)*base
           + .91*bell((x-.324+.75*(y+.843)-.057*rot)/.067)*bell((y+.837)/.043)
           + .28*bell((radial-.235)/.098)*(.5+.5*rot)+.37*bell(radial/.17);

    // Fine specular details travel with the glass rather than the studio.
    float f1 = q.x*.839+q.z*.544+.078*y+.025*veins;
    float f2 = q.z*.93-q.x*.368+.1*y-.034*cloud;
    float f3 = q.x*.742-q.z*.67+.11*y-.048*veins;
    float f4 = q.z*.607+q.x*.795+.19*y+.042*cloud;
    float field = smoothstep(.03,.46,radial);
    light -= field*(36.0*bell((f1-.145)/.171)*bell((y+.026)/.42)
                  + 43.0*bell((f3+.101)/.198)*bell((y-.25)/.457));
    white += field*(.67*bell(f1/.064)*bell((y+.025)/.231)
           + .96*bell((f1+.028)/.027)*bell((y-.389)/.09)
           + .85*bell(f2/.055)*bell((y-.53)/.071)
           + .60*bell((f2+.081)/.033)*bell((y+.466)/.117)
           + .89*bell((f3-.074)/.038)*bell((y+.093)/.134)
           + .59*bell((f4+.05)/.071)*bell((y-.104)/.19)
           + .65*bell((f4-.19)/.043)*bell((y-.349)/.15));
    white += .82*bell((px+.085)/(.034*size))*bell((sky-.64)/.084)
           + .63*bell((x-.408-.053*rot)/.055)*bell((y-.027)/.23)
           + .77*bell((x+.462-.044*rot)/.016)*bell((y-.723)/.024)
           + .55*bell((arc+.131)/.031)*bell((x+.344-.14*cloud)/.242)*base;
    white = mix(white,white*.61+.28*bell((x+.071)/.053)*bell((y+.721-.024*rot)/.182),pin);

    light = 180.0 + (light-180.0)*(1.0+.87*(uFinish.y-.85))*(1.0-.66*(uFinish.z-.25));
    white = white*uBox.z*(1.0-.55*(uFinish.z-.25))+.18*(.85-uFinish.y);
    float t = clamp(light/255.0,0.0,1.0)*6.0;
    int i = min(5,int(t));
    vec3 colour = mix(uPalette[i],uPalette[i+1],t-float(i));
    float grey = dot(colour,vec3(.2126,.7152,.0722));
    colour = mix(vec3(grey),colour,uFinish.w);
    if(darkStudio){
      // Light reaches the back of the glass from two vertical cards.
      // The centre transmits the dark backdrop. The etched band diffuses it.
      float transmitted=bell((wall.x+.51-.12*wall.y)/.18)*bell((wall.y-.16)/.68)
                       +.82*bell((wall.x-.69+.19*wall.y)/.105);
      float fresnel=pow(1.-clamp(-dot(incident,n),0.,1.),3.);
      float reflected=bell((bounce.x+.39-.19*bounce.y)/.24)*bell((bounce.y-.52)/.38)
                    +.71*bell((bounce.x-.73+.09*bounce.y)/.073)*bell(bounce.y/.65);
      float falloff=.125+.14*band+.08*cloud+.08*base+.18*pin;
      colour*=max(.05,falloff+uBox.z*(.33*transmitted+.17*caustic));
      white=.55*white+uBox.z*(.57*reflected+.62*fresnel*uFinish.x);
    }
    colour = mix(colour,vec3(1.0),clamp(white,0.0,1.0));
    // Preserve the very light edge of the frosted glass on either background.
    float grazing = max(0.0,-dot(incident,normalize(vNormal)));
    colour = mix(colour,vec3(1.0),.34*(1.0-smoothstep(0.0,.13,grazing)));
    gl_FragColor = vec4(colour,1.0);
  }
`;

export function glassMaterial() {
  return new ShaderMaterial({
    name: 'LollipopsGlass',
    toneMapped: false,
    vertexShader,
    fragmentShader,
    uniforms: {
      darkStudio: {value: false},
      uPalette: {value: colours.yellow},
      uSpin: {value: new Vector2(1, 0)},
      uBox: {value: new Vector4(0, 0, 1, 1)},
      uFinish: {value: new Vector4(1, .85, .25, 1)},
      uPin: {value: new Vector2(.13, -.315)},
    },
  });
}

export function updateGlass(material, settings, angle) {
  const {color, model, light, material: finish} = settings;
  const u = material.uniforms;
  u.uPalette.value = colours[color] || colours.yellow;
  u.uSpin.value.set(Math.cos(angle), Math.sin(angle));
  u.uBox.value.set(light.lightX*.008, light.lightY*.004, light.power/100, light.size/100);
  u.uFinish.value.set(light.rim/100, finish.transparency/100, finish.frost/100, finish.saturation/100);
  u.uPin.value.set(model.shaft/100, model.depth/100-1);
}
