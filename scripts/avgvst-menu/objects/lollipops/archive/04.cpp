// Orthographic ray tracer. Unit radius = 6 mm. Y is the pin's axis.
// All texture coordinates are sampled after the inverse Y rotation.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>
#include <string>
using namespace std;
constexpr double pi=3.141592653589793, ior=1.48, pin=.13, tip=.358, pitch=4*pi/180;
struct V{
 double x,y,z;
 V operator+(V q) const{return{x+q.x,y+q.y,z+q.z};}
 V operator-(V q) const{return{x-q.x,y-q.y,z-q.z};}
 V operator*(double s) const{return{x*s,y*s,z*s};}
};
double dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
double sq(double x){return x*x;}
V unit(V a){return a*(1/sqrt(max(1e-20,dot(a,a))));}
double sat(double a){return max(0.,min(1.,a));}
double smooth(double a,double b,double x){double t=sat((x-a)/(b-a));return t*t*(3-2*t);}
double card(double a,double b,double u,double soft){return smooth(a-soft,a+soft,u)*smooth(b+soft,b-soft,u);}
double bell(double x){return 1/(1+x*x*(1+.55*x*x));}
double mix(double x,double y,double t){return x+(y-x)*t;}
V reflect(V d,V n){return d-n*(2*dot(d,n));}
V transmit(V d,V n,double ratio,double& f){
 double c=-dot(d,n),k=1-ratio*ratio*(1-c*c);
 if(k<=0){f=1;return{};}
 double b=sqrt(k);
 f=.5*(sq((ratio*c-b)/(ratio*c+b))+sq((c-ratio*b)/(c+ratio*b)));
 return d*ratio+n*(ratio*c-b);
}
// r^2 + y^2 = 1 + profile(y). Shallow change of curvature in a single
// dielectric surface; no intersecting ring, metallic rim, or separate belt.
double profile(double h){
 const double y=abs(h);
 return .011*sq(y/.27)*smooth(.289,.265,y)-.0018*bell((y-.292)/.009)*smooth(.36,.304,y);
}
V normal(V p){
 const double derivative=(profile(p.y+.00015)-profile(p.y-.00015))/.0003;
 return unit({p.x,p.y-.5*derivative,p.z});
}
const V eye{0,sin(pitch),cos(pitch)},up{0,cos(pitch),-sin(pitch)};
double crossGlass(V p,V d,bool inside){
 const double q=-dot(p,d),base=q*q+1-dot(p,p),sign=inside?1.:-1.;
 if(base<-.026)return 1e5;
 double t=q+sign*sqrt(max(0.,base));
 for(int i=0;i<6;i++){
   double a=base+profile(p.y+t*d.y);
   if(a<0)return 1e5;
   double next=q+sign*sqrt(a);
   if(abs(next-t)<1e-7)return next;
   t=next;
 }
 return t;
}
struct Metal{double t=1e5; V n={};};
Metal crossPin(V p,V d){
 Metal m;
 double a=d.x*d.x+d.z*d.z,b=p.x*d.x+p.z*d.z,c=p.x*p.x+p.z*p.z-pin*pin;
 double k=b*b-a*c;
 if(k>0&&a>1e-10){
   double t=(-b-sqrt(k))/a;
   if(t>1e-6 && p.y+t*d.y>=tip){
     V h=p+d*t;
     m={t,unit({h.x,0,h.z})};
   }
 }
 if(d.y>1e-7) {
   double t=(tip-p.y)/d.y;V h=p+d*t;
   if(t>1e-6&&t<m.t&&h.x*h.x+h.z*h.z<pin*pin)m={t,{0,-1,0}};
 }
 return m;
}
struct Spin{
 double a,b;
 Spin(double theta):a(cos(theta)),b(sin(theta)){}
 V local(V p)const{return {a*p.x-b*p.z,p.y,b*p.x+a*p.z};}
 V world(V p)const{return {a*p.x+b*p.z,p.y,-b*p.x+a*p.z};}
};
// Polished silvery cylinder, light tent and thin black studio flags.
double silver(V n,V p,const Spin &turn){
 if(n.y<-.5)return 137;
 V loc=turn.local(n);
 double x=n.x+.014*loc.x*loc.z+.003*p.y;
 double c=200+28*x;
 c+=48*card(-.32,.38,x,.075);
 c+=57*card(-.75,-.53,x,.10);
 c-=131*card(-.49,-.375,x,.047);
 c-=168*card(.35,.47,x,.061);
 c+=32*card(.62,.85,x,.085);
 c-=109*card(-1.,-.91,x,.045);
 c-=64*card(.88,1.,x,.025);
 c-=41*bell((p.y-.99)/.038);
 return clamp(c,24.,254.);
}
double world(V d){
 // Reflection of a soft box on the left and a pair of tall strips on the right.
 const double x=d.x-.16*d.y,y=d.y+.035*d.x;
 double c=181+29*y-17*x;
 c-=80*card(-.97,-.66,x,.08)*smooth(.7,-.14,y);
 c+=85*card(.46,.79,x,.098);
 c+=76*card(-.61,-.3,x,.065)*smooth(-.2,.3,d.z);
 c+=600*card(-.86,-.42,x,.1)*card(.19,.62,y,.10)*smooth(-.28,.21,d.z);
 c+=540*card(.51,.68,x,.056)*card(-.66,.47,y,.11)*smooth(-.21,.48,d.z);
 c-=116*smooth(-.56,-.92,d.z);
 c+=215*bell((y+.68)/.154)*smooth(-.2,-.8,d.z);
 return c;
}
double transmitted(V d,V hit){
 // The white sweep wraps around the back of the pendant.
 double x=d.x+.11*d.y, y=d.y-.10*d.x;
 double c=231+9*y;
 c-=111*card(-.78,-.46,x,.15)*smooth(.58,-.26,y);
 c-=88*card(.5,.83,x,.17)*smooth(.64,-.10,y);
 c+=47*card(-.56,-.32,x,.078)*smooth(-.9,-.47,d.z);
 c-=72*smooth(-.70,-.06,d.z);
 c+=65*bell((y+.63)/.2);
 c-=33*bell((x+.10)/.32)*bell((y-.65)/.14);
 c-=28*bell((y+.88)/.10);
 c+=14*hit.y;
 return c;
}
struct Pixel {
 V c;double alpha;
 Pixel(double value,double a):c{value*.993,value,min(255.,value*1.008)},alpha(a){}
 Pixel(V rgb,double a):c(rgb),alpha(a){}
};
V blend(V a,V b,double k){return a*(1-k)+b*k;}
double softCap(double v){return v<246?max(0.,v):246+9*(1-exp((246-v)/13));}
Pixel trace(double u,double v,const Spin &spin){
 V o=V{u,0,0}+up*v+eye*3,d=eye*(-1);
 double t=crossGlass(o,d,false);
 Metal m=crossPin(o,d);
 if(m.t<t)return {silver(m.n,o+d*m.t,spin),1};
 if(t>100)return {0,0};
 V p=o+d*t,n=normal(p),q=spin.local(p);
 // Small changes in surface finish are fixed to the rotating glass.
 const double veins=sin(5*q.x+2.7*q.z+.9*q.y)*sin(2.4*q.z-3.1*q.y);
 const double cloud=sin(3.2*q.x-1.6*q.y+2.3*q.z+.61*veins);
 const double frost=smooth(.241,.301,abs(p.y));
 V g=spin.world({.024*cos(5.2*q.x+2.3*q.y+q.z),.017*veins,.018*cloud});
 V nf=unit(n+g);
 double f; V in=transmit(d,nf,1/ior,f);
 if(f>.9999)return{world(reflect(d,n)),1};
 V h=p;double optical=0,ray=1,length=0;bool metal=false;
 for(int k=0;k<4;k++){
   double dist=crossGlass(h,in,true);
   const Metal sm=crossPin(h,in);
   if(dist>100||dist<1e-5)break;
   if(sm.t<dist){
     V contact=h+in*sm.t;
     double shade=silver(sm.n,contact,spin);
     // A further image of the pin is diffused by the frosted back wall.
     if(k>0) {optical+=ray*221; ray=0; break;}
     double depth=smooth(.98,.44,contact.y);
     double core=bell((p.x+.019)/.108);
     shade=147+core*48+(shade-171)*(.32-.26*depth)+4*depth
            -35*bell((contact.y-tip)/.045)-35*bell((contact.y-.907)/.05);
     shade+=16*cloud+23*bell((contact.y-.6)/.087)*core;
     length+=sm.t;optical+=ray*shade;metal=true;ray=0;break;
   }
   length+=dist;h=h+in*dist;
   // Soft exit cone through the frosted back surface.
   V nn=unit((normal(h)*.56+unit(h)*.44)*(-1));double fr;
   V out=transmit(in,nn,ior,fr);
   if(fr<1){
     V local=spin.local(h);
     double caustic=sin(local.x*6.4+local.z*3.1+.63*local.y)*sin(local.z*4.6-local.y*3.3);
     const double incoming=transmitted(out,h)+caustic*26+cloud*12;
     optical+=ray*(1-fr)*incoming;
   }
   ray*=fr;
   if(ray<.045){optical+=ray*222;ray=0;break;}
   in=reflect(in,nn);
 }
 optical+=ray*228;
 double mist=(.145+.32*frost+.065*veins)*(1-exp(-length*1.6));
 double tint=242+8*p.y-6*p.x+10*cloud+8*veins;
 double c=mix(optical,tint,mist);
 if(!metal) c=mix(c,216+10*cloud+8*veins,.28);
 if(!metal) c-=21*bell((p.x+.12*cloud)/.34)*bell((p.y+.13)/.24);
 if(!metal) c-=26*bell((p.y-.557)/.042)*bell(p.x/.23);
 if(!metal) c-=24*bell((p.y-.755)/.105)*bell(p.x/.30);
 if(!metal)c-=48*bell((1.-p.y)/.19)*bell(p.x/.204);
 // Distant studio cards seen through the refracting ball, and soft
 // strata drifting past them. Irregularities are tied to the object.
 double radial=dot(p,eye);
 double rot=sin(q.x*3.1+q.y*2.7-q.z*1.1);
 double stripe=q.x-.085*sin(q.y*4.4+q.z*3.)+.09*q.y;
 double window=smooth(-.04,.63,q.z);
 double glimmer=bell((stripe+.38)/.085)*window;
 double veil=bell((stripe+.53)/.22)*window;
 double fog=metal?.24:1.;
 c+=fog*(25*bell((radial-.32)/.115)-59*bell((radial-.26)/.044)
     +20*bell((radial-.16)/.026)-47*bell((radial-.095)/.045));
 c+=fog*window*(-47*veil+77*glimmer)*(.43+.57*bell(q.y/.34));
 c+=fog*(15*rot*bell((p.y+.39)/.27)+12*cloud*bell((p.y-.4)/.24));
 double side=abs(p.y);
 double seams=side-.276;
 c+=fog*(-63*bell((seams-.006)/.009)+30*bell((seams+.014)/.017));
 c+=fog*(15*bell((side-.324)/.035)-15*bell((side-.362)/.051))*smooth(.2,.82,radial);
 c+=fog*(24*bell((p.y+.65+.2*p.x+.066*veins)/.115)+18*bell((p.y-.51-.23*p.x-.07*cloud)/.10));
 c+=fog*(-40*bell((p.x-.22-.074*cloud)/.20)+55*bell((p.x-.32-.065*cloud)/.084))*bell((p.y+.05)/.21);
 // Scatter from the polished inclusions inside the cloudy white material.
 const V center=spin.local(p+transmit(d,nf,1/ior,f)*.38);
 double wisp=sin(7*center.x-2.6*center.z+4.0*center.y+1.55*cloud);
 c+=(6.1*wisp+5.9*veins)*(metal?.18:1.);
 const V refl=reflect(d,nf);
 const double k=sat(f)*(1-.32*frost);
 c=mix(c,world(refl),k);
 const double glint=bell((q.x-.50+.23*q.y)/.14)*bell((q.y-.32)/.37)*smooth(-.12,.6,q.z);
 const double gleam=bell((q.x+.46-.12*q.y)/.12)*bell((q.y+.085)/.21)*smooth(.1,.68,q.z);
 c+=52*glint+40*gleam;
 c+=38*bell((q.x-.28+.10*q.y)/.079)*bell((q.y-.41)/.112)*smooth(.0,.68,q.z);
 c+=35*bell((p.x+.49)/.19)*bell((p.y-.58)/.09);
 c+=27*bell((p.x-.65)/.08)*bell((p.y+.27)/.32);
 if(metal)c+=22*bell((p.y-.601)/.084)*bell((p.x+.044)/.095);
 // Side reflections, soft white curved returns and a bright highlight.
 c+=fog*(-32*bell((p.x+.54-.08*rot)/.19)*bell((p.y-.073)/.2)+35*bell((p.x+.53-.08*rot)/.064)*bell((p.y-.12)/.12));
 c+=fog*31*bell((p.y+.31-.062*rot)/.026)*bell((p.x-.15)/.48);
 c+=fog*(21*bell((p.y-.44+.155*p.x+.021*rot)/.035)-16*bell((p.y-.38+.16*p.x+.021*rot)/.062))*bell((p.x-.18)/.5);
 c-=fog*19*bell((p.x+.321+.076*rot)/.103)*bell((p.y+.62)/.31);
 c+=fog*41*bell((p.y+.84+.02*rot)/.043)*bell((p.x+.08)/.47);
 c+=fog*36*bell((p.y-.067+.068*rot)/.052)*bell((p.x-.10*cloud)/.183);
 c+=fog*32*bell((p.x-.77)/.056)*bell((p.y-.19)/.39);
 c+=fog*42*bell((p.x+.61)/.108)*bell((p.y-.55)/.039);
 c+=fog*39*bell((p.x-.48)/.12)*bell((p.y-.648)/.065);
 c-=fog*22*bell((p.y+.40)/.193)*bell((p.x+.65)/.13);
 c-=fog*17*bell((radial-.36)/.081);
 c+=fog*21*bell((radial-.30)/.025);
 c-=fog*12*bell((p.y-.776)/.19);
 c+=fog*5;
 // Slightly varying transmission in the cast material. Two narrow, diffuse
 // light returns follow the cylinder in object space and cross the front and back.
 if (!metal) {
   const double r=sqrt(q.x*q.x+q.z*q.z)+1e-8;
   const double a=q.x/r, b=q.z/r;
   const double front=smooth(.04,.77,radial);
   const double slope=.19*sq(q.y-.2)-.08*q.y+.02*veins;
   const double sx=a*.932+b*.362+slope;
   const double tx=b*.813-a*.582-.32*q.y-.05*cloud;
   const double sideLight=bell((q.y+.09)/.47);
   const double a1=bell((sx+.125)/.18), a2=bell((sx-.064)/.064);
   const double b1=bell((tx-.08)/.118), b2=bell((tx+.08)/.053);
   c+=front*(.32+.68*sideLight)*(-54*a1+84*a2-29*b1+71*b2);
   c+=front*bell((q.y+.43-.22*sx+.033*cloud)/.064)*(57*bell(sx/.53)-36*bell((sx+.43)/.23));
   c+=front*bell((q.y-.55+.19*tx+.032*veins)/.092)*(36*bell(tx/.45)-56*bell((tx+.21)/.15));
   // Caustic arcs at the lower inside edge.
   double halo=radial-.426-.073*veins;
   c+=smooth(-.26,-.78,p.y)*(55*bell(halo/.038)-27*bell((halo-.069)/.067));
   c+=smooth(-.14,-.59,p.y)*(-19*bell((radial-.58)/.119)+26*bell((p.x-.38-.06*cloud)/.135));
   c+=18*bell((p.y+.75-.096*veins)/.058)*smooth(.1,.6,radial);
   c+=18*bell((side-.27-.006*veins)/.007)*sin(9*q.x-6*q.z+.76*cloud);
 }
 // Citrine study. The colour builds up in transmitted light, leaving
 // the front reflections neutral. Dark flags visible through the top half
 // are focused into a narrow strip where the curvature changes.
 double x=p.x,y=p.y,base=smooth(-.21,-.57,y);
 double lx=x+.11*rot+.037*veins;
 double ly=y-.034*veins-.025*cloud;
 double bar=card(-1.,-.095,lx,.113)*card(.017,.242,ly,.05);
 double flags=card(-.81,-.13,lx,.14)*bell((ly-.356+.04*x)/.048);
 double rim=bell((radial-.28)/.073);
 double gold=mix(224.,c,.62)+7*cloud+8*veins;
 gold+=base*(21-.08*(gold-225))+6*bell((x-.3)/.45);
 gold-=80*bar+87*flags+38*bell((lx-.69)/.154)*bell((ly-.16)/.49);
 gold-=19*smooth(.28,.92,y)+25*bell((x-.098)/.23)*bell((y-.90)/.09);
 gold+=34*bell((ly-.08-.133*x)/.068)*bell((x-.114)/.32);
 gold+=14*bell((x+.05*cloud)/.027)*bell((y-.02)/.33);
 gold+=21*bell((ly-.394+.143*x)/.046)*bell((x-.19)/.39);
 gold-=26*bell((lx+.225)/.094)*bell((y+.48)/.25);
 gold-=32*bell((side-.282)/.007);
 gold+=17*bell((side-.269)/.008);
 gold-=29*rim;
 // A darker strip seen through the lower half traces the curved glass.
 double contour=radial-.351-.052*rot;
 gold-=25*bell(contour/.041)*smooth(-.18,-.78,y);
 gold-=37*bell((x+.10+.096*cloud-.09*y)/.057)*bell((y+.49)/.29);
 gold+=19*bell((x-.115-.065*cloud-.13*y)/.055)*bell((y+.54)/.39);
 gold-=31*bell((x-.122*veins-.086*rot)/.154)*bell((y-.54)/.039);
 gold-=21*bell((x-.036*rot)/.19)*bell((y-.93)/.066);
 gold+=15*bell((x-.19-.158*veins)/.088)*card(-.16,.22,y,.049);
 gold-=15*bell((side-.276)/.006);
 gold-=17*smooth(.25,.07,radial);
 gold+=12*bell((y-.123-.09*x-.029*rot)/.035)*bell((x-.22)/.273);
 double l=clamp(gold,83.,338.);
 double depthTint=clamp(length-1.6,-.6,.6);
 V through={softCap(l*1.02+29),softCap(l-19+5*base-4*depthTint),
     softCap(49+.26*(l-150)+.55*max(0.,l-212)+36*base-15*depthTint)};
 through=blend(through,{255,246,188},.15*base+.095*frost);
 if(metal){
    // A shorter path to the metal keeps its reflections near white.
    double d=smooth(.98,.52,y);
    double v=clamp(1.22*c-47.,87.,255.);
    through={softCap(v+25),softCap(v+6),softCap(v-48.-14*d)};
    through=blend(through,{255,255,252},.92*bell((x+.04-.01*rot)/.087)*bell((y-.727)/.105));
    through=blend(through,{148,84,29},.52*bell((y-.96)/.068));
 }
 // Faint second reflection of the illuminated edge inside the glass.
 double inner=bell((radial-.42-.048*cloud)/.043);
 double glow=.39*inner*smooth(-.03,-.57,y)+.18*bell((ly+.83)/.052)*bell((x+.05)/.43);
 through=blend(through,{255,254,199},sat(glow));
 // Rectangular studio softboxes with narrow white cores and soft falloff.
 double u1=x+.462-.036*y-.082*rot;
 double v1=y-.113-.024*veins;
 double a1=card(-.101,.086,u1,.059)*card(-.188,.146,v1,.06);
 double b1=bell(u1/.16)*bell(v1/.213);
 double highlight=.71*a1+.19*b1;

 double arc=radial-.54+.03*cloud;
 highlight+=.83*bell(arc/.064)*card(.21,.76,x,.14)*smooth(.26,.65,y);
 highlight+=.46*bell((arc+.083)/.023)*card(.24,.62,x,.08)*smooth(.36,.8,y);
 highlight+=.53*bell((x+.35+.88*(y-.72)-.042*veins)/.037)*bell((y-.72)/.051);
 highlight+=.76*bell((x+.283+.91*(y-.766))/.017)*bell((y-.766)/.018);
 highlight+=.56*bell((x-.826+.103*y-.031*rot)/.042)*bell((y-.09)/.201);
 highlight+=.89*bell((x+.069-.022*cloud)/.024)*bell((y-.105+.024*rot)/.093);
 highlight+=.74*bell((y-.209+.048*x-.027*rot)/.025)*bell((x-.246-.08*cloud)/.18);
 highlight+=.67*bell((y-.351+.078*x-.015*veins)/.024)*bell((x-.216-.083*rot)/.218);
 highlight+=.60*bell((y+.042+.134*x+.012*cloud)/.023)*bell((x-.22-.147*rot)/.098);
 highlight+=.64*bell((side-.27-.006*cloud)/.008)*(.63+.37*rot)*bell((x+.25*veins)/.67);
 // Small bright features tied to the rotating normal field. They travel
 // across the front of the sphere and vanish naturally at grazing angles.
 double sweep=smooth(.02,.58,radial);
 double aa=q.x*.839+q.z*.544+.075*y+.042*veins;
 double bb=q.z*.93-q.x*.368+.1*y-.05*cloud;
 highlight+=sweep*(.92*bell(aa/.047)*bell((y+.19)/.151)*smooth(-.08,.24,q.z)
            +.66*bell((aa-.023)/.018)*bell((y-.037)/.071)*smooth(-.08,.24,q.z)
            +.93*bell(bb/.054)*bell((y-.486)/.079)
            +.83*bell((bb+.078)/.031)*bell((y+.515)/.15)
            +.51*bell((aa-.23)/.049)*bell((y+.079)/.19)*smooth(.12,-.33,q.z));
 highlight+=.62*bell((radial-.24)/.052)*(.5+.5*rot);
 highlight+=.56*bell((radial-.15)/.04);
 highlight+=.52*bell((ly+.39-.03*x)/.054)*bell((x+.564-.126*rot)/.22);
 double sideRay=sin(2.6*q.y+q.x*2.7+.3*cloud);
 double travel=q.x*.742-q.z*.67+.11*y-.048*veins;
 double crossBeam=q.z*.607+q.x*.795+.19*y+.042*cloud;
 double spec=bell((travel-.074)/.038)*bell((y+.09)/.16);
 double halo=bell((travel-.083)/.093)*bell((y+.08)/.25);
 double reflection=bell((crossBeam+.05)/.071)*bell((y-.006)/.09);
 double streak=bell((crossBeam-.19)/.043)*bell((y-.349)/.15);
 highlight+=sweep*(.92*spec+.27*halo+.78*reflection+.75*streak);
 highlight+=sweep*.75*bell((travel+.048)/.031)*bell((y+.44-.04*cloud)/.057);
 highlight+=sweep*.81*bell((bb-.154)/.028)*bell((y+.039)/.035);
 highlight+=.87*bell((x-.256-.096*rot)/.019)*bell((y-.106-.046*cloud)/.022);
 highlight+=.67*bell((x+.107-.054*cloud)/.034)*bell((y+.379-.026*rot)/.048);
 highlight+=.77*bell((x-.22-.059*veins)/.041)*bell((y-.637-.023*rot)/.019);
 highlight+=.60*bell((y+.074-.092*sideRay)/.049)*bell((x-.125-.06*cloud)/.18);
 highlight+=.73*bell((y-.103-.034*sideRay-.07*x)/.024)*bell((x-.18-.034*rot)/.146);
 highlight+=.78*bell((y-.292+.018*sideRay)/.009)*bell((x+.56)/.204);
 highlight+=.54*bell((y+.286+.009*sideRay)/.014)*bell((x-.42*rot)/.32);
 highlight+=.75*bell((x-.107-.078*cloud)/.055)*bell((y+.125+.023*rot)/.032);
 through=blend(through,{161,80,31},sweep*(.34*bell((travel+.066)/.112)*bell((y+.14)/.33)+.22*bell((crossBeam-.174)/.118)*bell((y+.5)/.42))*(metal?.08:1.));
 double white=sat(highlight*(metal?.31:1.));
 V rgb=blend(through,{255.,255.,255.},white);
 return {rgb,1};
}
int main(int argc,char** argv){
 if(argc<7)return 1;
 int w=atoi(argv[1]),h=atoi(argv[2]),aa=atoi(argv[3]),count=atoi(argv[4]);
 bool nav=atoi(argv[5]);string dir=argv[6];
 atomic<int> next{0};
 const double R=nav?w*92.4/208:w*.45, cy=nav?h*157./256:h*625./1120;
 auto worker=[&](){
   vector<unsigned char> data(4*w*h);
   while(true){
     int k=next.fetch_add(1);if(k>=count)break;
     Spin spin((argc>7?atof(argv[7]):0)+k*2*pi/count);
     for(int y=0;y<h;y++)for(int x=0;x<w;x++){
       V sum{}; double a=0;
       for(int j=0;j<aa;j++)for(int i=0;i<aa;i++){
         Pixel r=trace((x+(i+.5)/aa-w*.5)/R,(cy-y-(j+.5)/aa)/R,spin);
         sum=sum+r.c;a+=r.alpha;
       }
       V c=a>0?sum*(1./a):V{};
       auto dst=data.data()+4*(y*w+x);
       dst[0]=round(c.x);dst[1]=round(c.y);dst[2]=round(c.z);dst[3]=round(a*255/(aa*aa));
     }
     char name[1024];snprintf(name,sizeof(name),"%s/%03d.rgba",dir.c_str(),k);
     FILE* fp=fopen(name,"wb");if(!fp)abort();fwrite(data.data(),1,data.size(),fp);fclose(fp);
   }
 };
 vector<thread> threads;for(int i=0;i<min(6,count);i++)threads.emplace_back(worker);
 for(auto &t:threads)t.join();
}
