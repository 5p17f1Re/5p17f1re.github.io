// Orthographic turntable of the loose Heart of Avgvst insert.
// Coordinates are relative to half the heart's height. The axle is parallel to X.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>
using namespace std;

constexpr double pi=3.141592653589793;
double power=1, sizeFactor=1, lightX=0, lightY=0, rim=1, frost=.25;
struct V {
  double x,y,z;
  V operator+(V b) const {return {x+b.x,y+b.y,z+b.z};}
  V operator-(V b) const {return {x-b.x,y-b.y,z-b.z};}
  V operator*(double k) const {return {x*k,y*k,z*k};}
};
double dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V unit(V a){return a*(1/sqrt(max(1e-20,dot(a,a))));}
V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
double sq(double x){return x*x;}
double bell(double x){return 1/(1+sq(x)*(1+.7*sq(x)));}
double smooth(double a,double b,double x){
  double t=clamp((x-a)/(b-a),0.,1.);return t*t*(3-2*t);
}

// Continuous tapered volume with a shallow cleft through both sides of the crown.
V surface(double t,double a){
  double y=sin(t), r=.101*cos(t)+.447*(1+y)*sqrt(max(0.,1-sq(sq(max(0.,y)))));
  double x=r*cos(a), crown=smooth(.3,1,y);
  double notch=.82*sq(max(0.,1-sqrt(sq(x)+.0023)/.48))+.18*exp(-sq(x/.22));
  double z=r*sin(a)*(.55-.055*y)*(1-.132*smooth(.18,.79,y)*bell(x/.30));
  return {1.055*x,y+crown*(.053-.39*notch),z};
}

struct Vertex {V p,n;};
constexpr int rows=192, cols=256;
Vertex mesh[rows+1][cols+1];
void build(){
  for(int j=0;j<=rows;j++)for(int i=0;i<=cols;i++){
    double t=(j/(double)rows-.5)*pi,a=i*2*pi/cols, e=.0001;
    double v=clamp(t,-pi*.5+2*e,pi*.5-2*e);
    V u=surface(v+e,a)-surface(v-e,a), w=surface(v,a+e)-surface(v,a-e);
    mesh[j][i]={surface(t,a),unit(cross(u,w))};
  }
}

// Serif caps cut into the metal. Distances are in letter heights.
double segment(double x,double y,double x1,double y1,double x2,double y2){
  x-=x1;y-=y1;x2-=x1;y2-=y1;
  double t=clamp((x*x2+y*y2)/(x2*x2+y2*y2),0.,1.);
  return sqrt(sq(x-t*x2)+sq(y-t*y2));
}
double inscription(double x,double y,bool front){
  double d=10;
  auto stroke=[&](double x1,double y1,double x2,double y2,double r){
    d=min(d,segment(x,y,x1,y1,x2,y2)-r);
  };
  auto serif=[&](double a,double b){stroke(a-.167,b,a+.167,b,.045);};
  if(!front){
    if(x>.04){
      x-=.664;
      return abs(sqrt(sq(x/.49)+sq(y/.46))-1)*.47-.056-.032*sq(x/.49);
    }
    stroke(-.98,.45,-.98,-.45,.047);stroke(-.185,.45,-.185,-.45,.047);
    stroke(-.965,.445,-.21,-.44,.073);
    serif(-.185,.46);serif(-.98,.46);serif(-.98,-.46);
  }else if(x<-.488){
    x+=1.078;
    stroke(-.33,.45,.008,-.045,.078);stroke(.342,.46,.008,-.045,.046);
    stroke(0,-.04,0,-.46,.079);
    serif(-.345,.46);serif(.34,.46);serif(0,-.46);
  }else if(x<.485){
    stroke(-.26,.45,-.26,-.45,.077);
    for(double b:{-.46,.46}){
      stroke(-.40,b,.343,b,.046);stroke(.343,b,.356,b*.615,.045);
    }
    stroke(-.25,.017,.19,.017,.048);stroke(.19,.149,.19,-.108,.04);
  }else{
    x-=.96;
    // Round bowls and angled terminal of the S.
    stroke(-.31,-.27,-.32,-.454,.045);stroke(.286,.29,.29,.46,.045);
    // Each control point contains the X, Y and local half-width of the cut.
    auto arc=[&](V a,V b,V c,V e){
      V prev=a;
      for(int i=1;i<=12;i++){
        double t=i/12.,s=1-t;
        V pt=a*(s*s*s)+b*(3*s*s*t)+c*(3*s*t*t)+e*(t*t*t);
        double dx=pt.x-prev.x,dy=pt.y-prev.y;
        double u=clamp(((x-prev.x)*dx+(y-prev.y)*dy)/(dx*dx+dy*dy),0.,1.);
        V q=prev+(pt-prev)*u;
        d=min(d,sqrt(sq(x-q.x)+sq(y-q.y))-q.z);
        prev=pt;
      }
    };
    arc({.28,.315,.044},{.213,.536,.04},{-.303,.531,.036},{-.303,.253,.061});
    arc({-.303,.253,.061},{-.303,-.012,.079},{.31,.025,.089},{.31,-.259,.06});
    arc({.31,-.259,.06},{.31,-.536,.039},{-.208,-.539,.04},{-.313,-.318,.045});
  }
  return d;
}

// Fixed studio with opposing white softboxes and narrow dark flags.
// Keep subtle warm mids in the white gold, neutral reflections in the whites.
V shade(V p,V n,double c,double s){
  n=unit(n);
  double f=.76+.96*frost;
  V refl=n*(2*n.z)-V{0,0,1};
  double u=refl.x-.37*lightX, v=refl.y-.37*lightY;
  double key=bell((u+.13)/(.54*sizeFactor))*bell((v-.12)/(.64*sizeFactor));
  double strip=bell((abs(u)-.91)/(.149*sizeFactor))*bell((v+.04)/(.68*sizeFactor));
  double edge=bell((refl.z+.69)/(.14*f));
  double top=bell((refl.z+.36)/(.386*f))*smooth(.43,.92,v);
  double crown=bell((u-.09)/(.355*f))*bell((v-.922)/(.25*f))*bell((refl.z-.155)/(.173*f));
  double flag=bell((abs(u)+.035*v-.68)/(.14*f))*smooth(-.7,.24,refl.z);
  double horizon=bell((refl.z+.23-.225*u)/(.186*f))*bell((v+.27)/(.73*f));
  double side=bell((u-.39)/(.162*f))*bell((v+.85)/(.38*f));
  // The opposite lobe softly fills the crown cleft.
  crown*=1-.79*bell(p.x/.11)*smooth(.49,.73,p.y);
  double value=206+13*v+14*refl.z+power*(43*key+55*strip+54*top)
               -171*crown-28*flag-105*horizon-61*side-rim*(28*edge+50*bell((n.z-.077)/(.085*f)));
  value=205+(value-205)*(1-.62*(frost-.25));

  // Mirror the back face in object Y so the half turn reads NO upright.
  bool front=p.z>0;
  double x=(p.x-(front?.022:0))/(front?.199:.219),y=(p.y-.406)*(front?1:-1)/.207;
  if(abs(x)<1.74&&abs(y)<.60){
    double d=inscription(x,y,front);
    if(d<.039){
      double dx=inscription(x+.01,y,front)-inscription(x-.01,y,front);
      double dy=inscription(x,y+.01,front)-inscription(x,y-.01,front);
      double facet=(dx*.52-dy*.85*c*(front?1:-1))/.020;
      double groove=129+119*facet*bell((d+.019)/.056)+19*s;
      double cover=smooth(.013,-.009,d);
      value=value*(1-cover)+cover*groove+19*bell((d-.016)/.013);
    }
  }
  double tint=clamp((255-value)/49.,0.,1.);
  return {value+1.6*tint,value+.6*tint,value-.7*tint};
}

struct Hit {float depth,nx,ny,nz;};
void raster(Vertex a,Vertex b,Vertex c,vector<Hit>& hits,int w,int h){
  V u=b.p-a.p,v=c.p-a.p;
  double det=u.x*v.y-v.x*u.y;
  if(det<1e-10)return;
  int x0=max(0,(int)ceil(min({a.p.x,b.p.x,c.p.x}))),x1=min(w-1,(int)max({a.p.x,b.p.x,c.p.x}));
  int y0=max(0,(int)ceil(min({a.p.y,b.p.y,c.p.y}))),y1=min(h-1,(int)max({a.p.y,b.p.y,c.p.y}));
  for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
    double dx=x-a.p.x,dy=y-a.p.y;
    double k=(dx*v.y-dy*v.x)/det,l=(dy*u.x-dx*u.y)/det;
    if(k<-1e-8||l<-1e-8||k+l>1.00000001)continue;
    double z=a.p.z+u.z*k+v.z*l;
    Hit& hit=hits[y*w+x];
    if(z>hit.depth){
      V normal=a.n*(1-k-l)+b.n*k+c.n*l;
      hit={float(z),float(normal.x),float(normal.y),float(normal.z)};
    }
  }
}

int main(int argc,char** argv){
  if(argc<7)return 1;
  int width=atoi(argv[1]),height=atoi(argv[2]),aa=atoi(argv[3]),count=atoi(argv[4]);
  bool nav=atoi(argv[5]);int w=width*aa,h=height*aa;
  double start=argc>7?atof(argv[7]):0;
  if(argc>=14){
    power=atof(argv[8]);sizeFactor=atof(argv[9]);
    lightX=atof(argv[10]);lightY=atof(argv[11]);rim=atof(argv[12]);frost=atof(argv[13]);
  }
  if(width<1||height<1||aa<1||count<1||sizeFactor<=0)return 1;
  build();
  double scale=min(w*.62,h*(nav?.461:.448));
  atomic<int> next{0};
  auto worker=[&](){
    vector<Hit> hits(w*h);
    vector<unsigned char> data(4*width*height);
    for(;;){
      int frame=next.fetch_add(1);if(frame>=count)return;
      double angle=start+frame*2*pi/count,c=cos(angle),s=sin(angle);
      auto rotate=[&](V v){return V{v.x,c*v.y-s*v.z,s*v.y+c*v.z};};
      fill(hits.begin(),hits.end(),Hit{-2,0,0,0});
      Vertex line[2][cols+1];
      for(int j=0;j<=rows;j++){
        Vertex *row=line[j%2], *last=line[1-j%2];
        for(int i=0;i<=cols;i++){
          Vertex v=mesh[j][i];V p=rotate(v.p);
          row[i]={{(w-1)*.5+p.x*scale,(h-1)*.5+p.y*scale,p.z},rotate(v.n)};
          if(i&&j){
            raster(last[i-1],row[i-1],row[i],hits,w,h);
            raster(last[i-1],row[i],last[i],hits,w,h);
          }
        }
      }
      for(int j=0;j<height;j++)for(int i=0;i<width;i++){
        V sum{};int alpha=0;
        for(int y=j*aa;y<(j+1)*aa;y++)for(int x=i*aa;x<(i+1)*aa;x++){
          Hit hit=hits[y*w+x];if(hit.depth<-1.5)continue;
          double v=(y-(h-1)*.5)/scale,z=hit.depth;
          V p{(x-(w-1)*.5)/scale,v*c+z*s,-v*s+z*c};
          sum=sum+shade(p,{hit.nx,hit.ny,hit.nz},c,s);alpha++;
        }
        V rgb=sum*(1./max(1,alpha));
        auto dst=data.data()+4*((height-j-1)*width+i);
        auto byte=[](double x){return (unsigned char)round(clamp(x,0.,255.));};
        dst[0]=byte(rgb.x);dst[1]=byte(rgb.y);dst[2]=byte(rgb.z);dst[3]=byte(255.*alpha/(aa*aa));
      }
      char name[1024];snprintf(name,sizeof(name),"%s/%03d.rgba",argv[6],frame);
      FILE* fp=fopen(name,"wb");if(!fp)abort();fwrite(data.data(),1,data.size(),fp);fclose(fp);
    }
  };
  vector<thread> threads;for(int i=0;i<min(5,count);i++)threads.emplace_back(worker);
  for(auto &t:threads)t.join();
}
