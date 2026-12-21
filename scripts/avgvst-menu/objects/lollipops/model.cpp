// Perspective ray tracer. Unit radius = 6 mm. Y is the pin's axis.
// All texture coordinates are sampled after the inverse Y rotation.
#include "../../shared/camera.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <fstream>
#include <thread>
#include <vector>
#include <string>
using namespace std;
constexpr double pi=3.141592653589793, ior=1.48, pitch=2.8*pi/180;
// Parameters are fixed before the render threads start. Angles are in radians.
double pin=.13, tip=-.315, power=1, sizeFactor=1, lightX=0, lightY=0, rim=1, transparency=.85, matte=.25;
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
// The Blender mesh defines r² at each latitude. Interpolate deviations
// from a unit sphere so a spherical cap stays spherical at all resolutions.
struct Section {double h,delta,slope,inv,b,c,d;};
vector<Section> sections;
int lowerBound[2049];
double minY=1,maxY=-1,maxDelta=0;
bool loadProfile(const char *file){
 ifstream input(file,ios::binary);
 char magic[4];
 uint32_t count;
 if(!input.read(magic,4)||string(magic,4)!="AVP1"||
    !input.read(reinterpret_cast<char*>(&count),4)||count<3||count>100000)return false;
 sections.resize(count);
 double previous=-2;
 for(auto &s:sections){
   double pair[2];
   if(!input.read(reinterpret_cast<char*>(pair),sizeof pair))return false;
   s.h=pair[0];
   if(!(s.h>previous && s.h<=1 && pair[1]>=0 && pair[1]<=4))return false;
   previous=s.h;
   s.delta=pair[1]+sq(s.h)-1;
   // Remove float32 vertex noise on the untouched spherical caps.
   if(abs(s.delta)<1e-6)s.delta=0;
   maxDelta=max(maxDelta,s.delta);
 }
 if(sections.front().h!=-1||sections.back().h!=1)return false;
 // Weighted secants for non-uniform cubic Hermite interpolation.
 for(int i=1;i<int(count)-1;i++){
   auto &s=sections[i],&l=sections[i-1],&r=sections[i+1];
   double a=s.h-l.h,b=r.h-s.h;
   s.slope=((s.delta-l.delta)*(b/a)+(r.delta-s.delta)*(a/b))/(a+b);
 }
 for(int i=0;i<int(count)-1;i++){
   auto &s=sections[i],&r=sections[i+1];
   double width=r.h-s.h,diff=r.delta-s.delta;
   s.inv=1/width;
   s.b=s.slope*width;
   s.c=3*diff-2*s.b-width*r.slope;
   s.d=s.b+width*r.slope-2*diff;
   if(s.delta||r.delta||s.slope||r.slope){
     minY=min(minY,s.h);
     maxY=max(maxY,r.h);
   }
 }
 // Narrow the search to one or two intervals per ray sample.
 for(int i=0,j=0;i<=2048;i++){
   while(j<int(count)-2&&sections[j+1].h<=i/1024.-1)j++;
   lowerBound[i]=j;
 }
 return true;
}
double profile(double h){
 if(h<=minY||h>=maxY)return 0;
 int i=lowerBound[int((h+1)*1024)];
 while(sections[i+1].h<=h)i++;
 const auto &s=sections[i];
 double t=(h-s.h)*s.inv;
 return s.delta+t*(s.b+t*(s.c+t*s.d));
}
V normal(V p){
 const double derivative=(profile(p.y+.00015)-profile(p.y-.00015))/.0003;
 return unit({p.x,p.y-.5*derivative,p.z});
}
const V eye{0,sin(pitch),cos(pitch)},up{0,cos(pitch),-sin(pitch)};
double crossGlass(V p,V d,bool inside){
 const double q=-dot(p,d),base=q*q+1-dot(p,p),sign=inside?1.:-1.;
 if(base<-(maxDelta+.001))return 1e5;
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
   if(t>1e-6 && p.y+t*d.y<=tip){
     V h=p+d*t;
     m={t,unit({h.x,0,h.z})};
   }
 }
 if(d.y< -1e-7) {
   double t=(tip-p.y)/d.y;V h=p+d*t;
   if(t>1e-6&&t<m.t&&h.x*h.x+h.z*h.z<pin*pin)m={t,{0,1,0}};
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
 if(n.y>.5)return 216;
 V loc=turn.local(n);
 double x=n.x+(.014*loc.x*loc.z-.003*p.y)*smooth(-1.18,-.97,p.y);
 double c=200+28*x;
 c+=48*card(-.32,.38,x,.075);
 c+=57*card(-.75,-.53,x,.10);
 c-=131*card(-.49,-.375,x,.047);
 c-=168*card(.35,.47,x,.061);
 c+=32*card(.62,.85,x,.085);
 c-=109*card(-1.,-.91,x,.045);
 c-=64*card(.88,1.,x,.025);
 c-=47*bell((p.y+.99)/.042);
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
 Pixel(double value,double a):c{clamp(value,0.,255.),0.,255.},alpha(a){}
 Pixel(V rgb,double a):c(rgb),alpha(a){}
};
V blend(V a,V b,double k){return a*(1-k)+b*k;}
double softCap(double v){return v<246?max(0.,v):246+9*(1-exp((246-v)/13));}
Pixel trace(double u,double v,double distance,const Spin &spin){
 const V o=eye*distance,d=unit(V{u,0,0}+up*v-o);
 double t=crossGlass(o,d,false);
 Metal m=crossPin(o,d);
 if(m.t<t)return {silver(m.n,o+d*m.t,spin),1};
 if(t>100)return {0,0};
 V p=o+d*t,n=normal(p),q=spin.local(p);
 // Small changes in surface finish are fixed to the rotating glass.
 const double veins=sin(5*q.x+2.7*q.z+.9*q.y)*sin(2.4*q.z-3.1*q.y);
 const double cloud=sin(3.2*q.x-1.6*q.y+2.3*q.z+.61*veins);

 V g=spin.world({.024*cos(5.2*q.x+2.3*q.y+q.z),.017*veins,.018*cloud});
 V nf=unit(n+g);
 double f; V in=transmit(d,nf,1/ior,f);
 if(f>.9999)return{V{135.,100.,0.},1};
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
     double depth=smooth(-.98,-.44,contact.y);
     double core=bell((p.x+.019)/.108);
     shade=152+core*43+(shade-171)*(.46-.28*depth)+5*depth
            -32*bell((contact.y-tip)/.048)-35*bell((contact.y+.907)/.05);
     shade+=16*cloud+23*bell((contact.y+.6)/.087)*core;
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
 // The three channels record transmitted light, neutral reflections and
 // exposed metal. The same light field is shared by all glass colours.
 double x=p.x,y=p.y,side=abs(y),radial=dot(p,eye);
 double rot=sin(q.x*3.1+q.y*2.7-q.z*1.1);
 double field=smooth(.03,.46,radial);
 double shell=smooth(.257,.317,side);
 double band=1-shell;
 double base=smooth(-.30,-.69,y);
 // Diffuse the secondary images at the shoulders where the surface bends
 // sharply. This keeps the pin's tip from forming a separate floating line.
 const double clarity=smooth(.336,.399,side);
 double soft=clamp((optical-201)*.35,-38.,28.)*mix(.08,1.,clarity+band*(1.-clarity));
 double light=146+soft+17*veins+8*cloud+9*rot+7*y+17*base;
 light+=16*band+21*bell((x+.46+.081*rot)/.32);
 light-=38*bell((x-.59-.035*rot)/.193)*bell((y-.095)/.61);
 light-=40*bell((radial-.34)/.155);
 light+=21*bell(radial/.21);
 double hair=y+.266+.011*veins;
 double arc=y+.775-.36*x*x-.38*sq(x*x)-.094*x-.033*rot;
 light-=(81+24*x+16*cloud)*bell(arc/.045)*smooth(-.227,-.44,y);
 light-=21*bell((arc-.063)/.11)*smooth(-.25,-.40,y);
 light+=27*bell((arc+.083)/.035)*smooth(-.25,-.41,y);
 light-=82*bell((hair+.012)/.021)+37*bell((y-.287)/.017);
 light+=29*bell((y-.265)/.018)+19*bell((y+.249)/.013);
 light-=26*bell((y-.327)/.027);
 light+=17*bell((x-.103-.043*veins)/.115)*bell((y-.022)/.414);
 light-=18*bell((x+.139-.038*veins)/.088)*bell((y+.173)/.29);
 if(metal && clarity>0){
    // The lower caustic still passes in front of the embedded stem.
    double stem=116+(optical-170)*.77+5*rot+15*veins;
    stem-=35*bell((y+.397)/.032)+26*bell((y+.55)/.047);
    stem+=43*bell((x+.09)/.032);
    stem-=31*bell((x-.105)/.024);
    light=mix(light,stem,clarity*(.76-.34*bell(arc/.067)));
 }
 light-=29*bell((x-.005)/.099)*bell((y+.208-.009*rot)/.056);
 // Curved white studio reflections are strongest at grazing angles. The
 // front-surface catchlights shift with local variations in the polish.
 double sky=y-lightY;
 double px=x-.47-lightX+.43*(sky-.52)+.18*sq(sky-.6)-.045*veins;
 double key=bell(px/(.16*sizeFactor))*card(.356,.845,sky,.106*sizeFactor);
 double edge=smooth(.274,.364,y);
 double large=.95*key+.21*bell(px/(.302*sizeFactor))*bell((sky-.64)/.304);
 double right=bell((x-.51-.046*rot+.08*y)/.139);
 double white=.17*bell((x+.411+.038*cloud)/.19)*bell((y-.49)/.29);
 white+=large*edge+right*band*.67;
 // A large overhead softbox and a pair of strip lights. Use the reflected
 // direction to bend the top reflections around the dome, in world space.
 const V reflected=reflect(d,nf);
 const double dome=smooth(.31,.44,y);
 const double crown=radial-.46-.017*cloud;
 white+=dome*(.98*bell(crown/.068)*card(-.16,.64,x,.104)*smooth(.48,.72,y)
              +.57*bell((reflected.x+.14)/.19)*bell((reflected.z+.17)/.16)
              +.87*bell((radial-.315+.013*veins)/.043)*card(-.54,.018,x,.075)*smooth(.65,.83,y));
 white+=.91*bell((x+.394-.054*rot+.77*(y-.781))/.054)*bell((y-.781)/.058);
 white+=.96*bell((x+.292-.037*rot+.73*(y-.838))/.021)*bell((y-.838)/.023);
 white+=.78*bell((x+.677-.013*cloud-.53*(y-.5))/.036)*bell((y-.56)/.17);
 white+=.69*bell((x+.846+.016*veins)/.054)*band;
 white+=.76*bell((x-.863-.013*cloud)/.035)*band;
 white+=.64*bell((x-.177-.071*rot)/.037)*bell((y-.028)/.172);
 // The rounded shoulder picks up a long, broken horizontal reflection.
 // Its centre follows the shoulder; only the intensity travels with the spin.
 const double lip=y-.294+.003*veins;
 const double strip=card(-.92,.76,x,.14)*(.38+.49*bell((x+.39+.11*rot)/.26)+.11*rot);
 white+=rim*strip*(.98*bell(lip/.011)+.38*bell(lip/.036));
 white+=rim*.72*bell((lip+.007)/.017)*bell((x-.51+.12*rot)/.139);
 white+=rim*.86*bell(lip/.014)*bell((x+.52+.057*cloud)/.138);
 white+=rim*.83*bell((y+.253+.004*veins)/.010)*(.72+.28*rot);
 white+=.91*bell((arc+.062)/.017)*bell((x+.47-.084*rot)/.196)*base;
 white+=.91*bell((x-.324+.75*(y+.843)-.057*rot)/.067)*bell((y+.837)/.043);
 white+=.28*bell((radial-.235)/.098)*(.5+.5*rot);
 white+=.37*bell(radial/.17);
 double f1=q.x*.839+q.z*.544+.078*y+.025*veins;
 double f2=q.z*.93-q.x*.368+.1*y-.034*cloud;
 double f3=q.x*.742-q.z*.67+.11*y-.048*veins;
 double f4=q.z*.607+q.x*.795+.19*y+.042*cloud;
 light-=field*(36*bell((f1-.145)/.171)*bell((y+.026)/.42)+43*bell((f3+.101)/.198)*bell((y-.25)/.457));
 white+=field*(.67*bell(f1/.064)*bell((y+.025)/.231)
      +.96*bell((f1+.028)/.027)*bell((y-.389)/.09)
      +.85*bell(f2/.055)*bell((y-.53)/.071)
      +.60*bell((f2+.081)/.033)*bell((y+.466)/.117)
      +.89*bell((f3-.074)/.038)*bell((y+.093)/.134)
      +.59*bell((f4+.05)/.071)*bell((y-.104)/.19)
      +.65*bell((f4-.19)/.043)*bell((y-.349)/.15));
 white+=.82*bell((px+.085)/(.034*sizeFactor))*bell((sky-.64)/.084);
 white+=.63*bell((x-.408-.053*rot)/.055)*bell((y-.027)/.23);
 white+=.77*bell((x+.462-.044*rot)/.016)*bell((y-.723)/.024);
 white+=.55*bell((arc+.131)/.031)*bell((x+.344-.14*cloud)/.242)*base;
 if(metal)white=mix(white,white*.61+.28*bell((x+.071)/.053)*bell((y+.721-.024*rot)/.182),clarity);
 // Diffusion lifts the shadows and attenuates the transmitted image.
 light=180+(light-180)*(1+.87*(transparency-.85))*(1-.66*(matte-.25));
 white=white*power*(1-.55*(matte-.25))+.18*(.85-transparency);
 return {V{clamp(light,0.,255.),255.*sat(white),0.},1};
}
int main(int argc,char** argv){
 if(argc<18||!loadProfile(argv[17])){
   fprintf(stderr,"Missing or invalid Blender profile.bin for Lollipops\n");
   return 1;
 }
 int w=atoi(argv[1]),h=atoi(argv[2]),aa=atoi(argv[3]),count=atoi(argv[4]);
 bool nav=atoi(argv[5]);string dir=argv[6];
 pin=atof(argv[8]);tip=atof(argv[9]);
 power=atof(argv[10]);sizeFactor=atof(argv[11]);
 lightX=atof(argv[12]);lightY=atof(argv[13]);rim=atof(argv[14]);
 transparency=atof(argv[15]);matte=atof(argv[16]);
 atomic<int> next{0};
 // Preserve the apparent radius of a unit sphere at the tangent rays.
 const double radius=nav?w*92.4/208:w*.45, cy=h*.5;
 const double focal=camera85::focalPixels(w,h), distance=hypot(1.,focal/radius), R=focal/distance;
 auto worker=[&](){
   vector<unsigned char> data(4*w*h);
   while(true){
     int k=next.fetch_add(1);if(k>=count)break;
     Spin spin(atof(argv[7])+k*2*pi/count);
     for(int y=0;y<h;y++)for(int x=0;x<w;x++){
       V sum{}; double a=0;
       for(int j=0;j<aa;j++)for(int i=0;i<aa;i++){
         Pixel r=trace((x+(i+.5)/aa-w*.5)/R,(cy-y-(j+.5)/aa)/R,distance,spin);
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
