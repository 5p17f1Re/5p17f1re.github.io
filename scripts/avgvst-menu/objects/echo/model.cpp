// Phase 3. Orthographic side view of the fluted drop. The stem continues
// above the crop. Model units follow the outline of the catalogue photo.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>
#include <vector>

using namespace std;

namespace {
constexpr double tau = 6.283185307179586;
constexpr int folds = 12;
struct V {
  double x, y, z;
  V operator+(V v) const { return {x+v.x,y+v.y,z+v.z}; }
  V operator-(V v) const { return {x-v.x,y-v.y,z-v.z}; }
  V operator*(double k) const { return {x*k,y*k,z*k}; }
  V cross(V v) const { return {y*v.z-z*v.y, z*v.x-x*v.z, x*v.y-y*v.x}; }
  V normalized() const { return *this * (1/sqrt(x*x+y*y+z*z)); }
};
double sat(double x) { return clamp(x,0.,1.); }
double smooth(double t) { t=sat(t); return t*t*(3-2*t); }
double mix(double a,double b,double t) { return a+(b-a)*t; }

// The outer crests and inner valleys follow different cubic profiles.
// Paired controls describe radius and height (y down), including the turned lip.
struct Pair { double r, y, vr, vy; };
constexpr Pair profile[] = {
  {22,-70,22,-70},
  {26,95,26,95}, {32,312,32,312}, {40,478,39.6,478},
  {48,644,47.2,644}, {56,722,52,722}, {94,783,82,785},
  {132,844,112,848}, {228,863,177,867}, {246,892,189,895},
  {259,914,202,916}, {242,927,190,912}, {215,926,174,912},
  {164,924,134,895}, {65,851,52,849}, {26,806,24,806},
};
constexpr int pieces = (sizeof(profile)/sizeof(Pair)-1)/3;
double furrow(double t,double a) {
  double phase = a + .012*smooth((t-1)/2.4) + .008*sin(3*a+.4);
  return .5+.5*cos(folds*phase);
}
V surface(double t,double a) {
  int k = clamp(int(t),0,pieces-1);
  double u=t-k, v=1-u;
  const Pair *p=profile+3*k;
  double valley = furrow(t,a);
  valley = (1-sqrt(1-.985*valley))/(1-sqrt(.015));
  valley *= 1-.29*(1-valley)*smooth(t-2);
  auto point = [=](Pair q) -> V {
    return {mix(q.r,q.vr,valley), mix(q.y,q.vy,valley),0};
  };
  V xy=point(p[0])*(v*v*v)+point(p[1])*(3*v*v*u)
      +point(p[2])*(3*v*u*u)+point(p[3])*(u*u*u);

  // The cast hem has a slight undulation around the circumference.
  double hem=smooth((t-1.6)/1.55);
  double r=xy.x*(1+hem*(.009*cos(3*a-.45)+.006*sin(5*a)));
  double y=xy.y+hem*(2.3*sin(2*a+.35)+1.4*cos(5*a+.75));
  return {r*sin(a),y,r*cos(a)};
}
struct Vertex { V p,n; double groove; };
constexpr int segments=folds*48, rows=pieces*36;
vector<Vertex> buildDrop() {
  vector<Vertex> drop;
  drop.reserve((rows+1)*segments);
  constexpr double d=1e-5;
  for(int j=0;j<=rows;++j) for(int i=0;i<segments;++i) {
    double a=tau*i/segments, t=double(j)*pieces/rows;
    V around=surface(t,a+d)-surface(t,a-d);
    V along=surface(t+d,a)-surface(t-d,a);
    V p=surface(t,a);
    double groove=pow(furrow(t,a),4)*smooth((t-1)/1.5);
    drop.push_back({p,around.cross(along).normalized(),groove});
  }
  return drop;
}

struct Studio {
  double power, size, lightX, lightY, rim, frost;

  // Mirror the light tent, vertical black flags and two softboxes in the metal.
  double silver(V n,double groove) const {
    n=n.normalized();
    V r=n*(2*n.z)-V{0,0,1};
    double x=r.x-.36*lightX, y=r.y+.4*lightY;
    double blur=.036+.29*frost*frost;
    auto card=[&](double delta,double width,double feather) {
      return smooth((width+feather+blur-abs(delta))/(2*(feather+blur)));
    };
    double light=186+14*r.z-10*r.y;
    double face=smooth((r.z+.45)/.55);
    double side=smooth((.42-r.z)/.5);
    light-=face*(146*card(x+.075+.23*y,.052,.025)
                +71*card(x-.9+.2*y,.098,.066)
                +56*card(x+.96-.28*y,.18,.1));
    light-=side*(102*card(x-.68-.28*y,.132,.065)
                +93*card(x+.56+.22*y,.158,.09));
    light-=66*card(y+.71-.14*x,.096,.13);
    light-=80*card(y-.63+.1*x,.12,.09);
    double shines=face*(55*card(x+.45+.26*y,.27*size,.146)
                       +56*card(x-.28+.15*y,.23*size,.124));
    shines+=79*card(abs(x)-.38-.075*y,.135*size,.065)*card(y+.87,.128*size,.06);
    shines+=26*card(y+.36-.15*x,.16*size,.095);
    shines+=side*(75*card(x+.276+.22*y,.095*size,.05)
                 +62*card(x-.38-.23*y,.12*size,.056));
    shines+=rim*42*card(n.z-.375,.073*size,.04);
    light=46+.78*max(0.,light)+.91*power*shines;
    light=mix(198,light,1.12-.48*frost);
    light*=1-.44*groove;
    return mix(59,light,smooth((n.z-.11)/.255));
  }
};

struct Sample { float depth=-1000, value=0; };
void triangle(const Vertex &a,const Vertex &b,const Vertex &c,
              vector<Sample> &buffer,int w,int h,const Studio &studio) {
  V ab=b.p-a.p, ac=c.p-a.p;
  double area=ab.x*ac.y-ab.y*ac.x;
  if(area<=1e-9) return;
  int x0=max(0,int(ceil(min({a.p.x,b.p.x,c.p.x}))));
  int x1=min(w-1,int(floor(max({a.p.x,b.p.x,c.p.x}))));
  int y0=max(0,int(ceil(min({a.p.y,b.p.y,c.p.y}))));
  int y1=min(h-1,int(floor(max({a.p.y,b.p.y,c.p.y}))));
  for(int y=y0;y<=y1;++y) for(int x=x0;x<=x1;++x) {
    double dx=x-a.p.x,dy=y-a.p.y;
    double u=(dx*ac.y-dy*ac.x)/area;
    double v=(dy*ab.x-dx*ab.y)/area;
    if(min({u,v,1-u-v}) < -1e-8) continue;
    double z=a.p.z+ab.z*u+ac.z*v;
    Sample &s=buffer[y*w+x];
    if(z<=s.depth) continue;
    V n=a.n*(1-u-v)+b.n*u+c.n*v;
    double groove=a.groove*(1-u-v)+b.groove*u+c.groove*v;
    s={float(z),float(studio.silver(n,groove))};
  }
}
void render(const vector<Vertex> &model,const Studio &studio,double angle,
            int w,int h,int aa,bool nav,const string &path) {
  int sw=w*aa, sh=h*aa;
  vector<Sample> buffer(sw*sh);
  auto view=model;
  double co=cos(angle),si=sin(angle);
  constexpr double pitch=.056;
  auto rotate=[=](V v)->V {
    double z=v.z*co-v.x*si;
    return {v.x*co+v.z*si,v.y*cos(pitch)+z*sin(pitch),z*cos(pitch)-v.y*sin(pitch)};
  };
  double scale=sw*(nav?.878:.862)/500;
  for(auto &v:view) {
    v.p=rotate(v.p);
    v.p.x=sw*.5+scale*v.p.x-.5;
    v.p.y=sh*.855+scale*(v.p.y-942)-.5;
    v.n=rotate(v.n);
  }
  for(int j=0;j<rows;++j) for(int i=0;i<segments;++i) {
    int a=j*segments+i,b=j*segments+(i+1)%segments;
    triangle(view[a],view[b],view[a+segments],buffer,sw,sh,studio);
    triangle(view[b],view[b+segments],view[a+segments],buffer,sw,sh,studio);
  }
  vector<unsigned char> data(4*w*h);
  for(int y=0;y<h;++y) for(int x=0;x<w;++x) {
    double sum=0;
    int hits=0;
    for(int j=0;j<aa;++j) for(int i=0;i<aa;++i) {
      Sample s=buffer[(y*aa+j)*sw+x*aa+i];
      if(s.depth>-1000) { sum+=s.value; ++hits; }
    }
    if(!hits) continue;
    auto dst=&data[4*(y*w+x)];
    double gray=clamp(sum/hits,0.,255.);
    dst[0]=round(gray*.996);
    dst[1]=round(gray);
    dst[2]=round(min(gray*1.012,255.));
    dst[3]=round(255.*hits/(aa*aa));
  }
  FILE* fp=fopen(path.c_str(),"wb");
  if(!fp || fwrite(data.data(),1,data.size(),fp)!=data.size() || fclose(fp)) abort();
}
} // namespace

int main(int argc,char **argv) {
  if(argc<7) return 1;
  int w=atoi(argv[1]), h=atoi(argv[2]), aa=atoi(argv[3]), count=atoi(argv[4]);
  if(w<=0 || h<=0 || aa<=0 || count<=0) return 1;
  bool nav=atoi(argv[5]);
  auto arg=[&](int i,double fallback) { return argc>i?atof(argv[i]):fallback; };
  Studio studio{arg(8,1),arg(9,1),arg(10,0),arg(11,0),arg(12,1),arg(13,.25)};
  const auto model=buildDrop();
  atomic<int> next{0};
  auto worker=[&] {
    for(;;) {
      int k=next.fetch_add(1);
      if(k>=count) break;
      char name[32];
      snprintf(name,sizeof(name),"/%03d.rgba",k);
      render(model,studio,arg(7,0)+k*tau/count,w,h,aa,nav,string(argv[6])+name);
    }
  };
  vector<thread> threads;
  for(int i=0;i<min(6,count);++i) threads.emplace_back(worker);
  for(auto& t:threads) t.join();
}
