// Steklyarus & Biser. Blender bakes the three-quarter pose into model.mesh.
// Spin about the vertical through the centre, with a fixed camera and studio.
#include "../../shared/mesh.h"
#include "../../shared/camera.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

using namespace std;
namespace {
constexpr float pi = 3.141592654f;
struct Vec {
    float x,y,z;
    Vec operator*(float s) const {return {x*s,y*s,z*s};}
    Vec operator+(Vec p) const {return {x+p.x,y+p.y,z+p.z};}
    Vec operator-(Vec p) const {return {x-p.x,y-p.y,z-p.z};}
    float length2() const {return x*x+y*y+z*z;}
    Vec unit() const {return *this*(1.f/sqrtf(length2()));}
};
inline float sq(float x){return x*x;}
inline float sat(float x){return clamp(x,0.f,1.f);}
inline float bell(float x){return expf(-x*x);}
struct Lights {
    float power,size,x,y,rim,frost;
};

struct Vertex { Vec p,n; float groove; };

float studio(Vec n, float groove, float x, float y, Vec view, const Lights& l) {
    float facing=sat(n.x*view.x+n.y*view.y+n.z*view.z);
    Vec refl=n*(2*facing)-view;
    float u=refl.x+.18f*x-.24f*l.x+.08f*y;
    float v=refl.y+.09f*y-.26f*l.y;
    float s=l.size*(.8f+.8f*l.frost);
    // Satin inside wall. Wide bands of reflected light, darkened at the lip.
    if(groove>1 && groove<2.5f) {
        float axial=(groove-2)*5.21f;
        // Stagger the brushing in object space so the fine lines cannot form bands.
        float t=axial*189.f+2.8f*sinf(n.y*39.f)+1.2f*sinf(n.x*84.f);
        float grain=3.1f*sinf(31.3f*sinf(t)+5.5f*sinf(t*1.78f))+
                    2.2f*sinf(13.9f*sinf(t*.73f)+1.4f*sinf(n.y*139.f));
        float brushed=176-24*sq(n.y)+18*refl.z+10*v+grain;
        float strip=n.y-.15f*l.y;
        brushed+=l.power*(50*bell((strip-.095f)/(.35f*s))+
                     41*bell((strip-.39f)/(.028f*s))*sat(.5f-axial)+
                     52*bell((strip+.32f)/(.018f*s))*sat(.8f+axial));
        brushed-=22*sq(axial)-6*axial;
        if(groove<1.78f)brushed=156+grain+29*v;
        return clamp(brushed,75.f,250.f);
    }
    if(groove>2.5f) {
        float upper=sat((v+.04f)*4);
        float spec=203.f+8*y-21*sq(v)+26*refl.z;
        spec+=l.power*(95*bell((u+.42f-.1f*v)/(.43f*s))*bell((v-.26f)/(.74f*s))+
                     48*bell((v+.48f-.16f*u)/(.31f*s))+
                     l.rim*63*bell((u-.61f+.3f*v)/(.29f*s)));
        spec-=upper*(150*bell((u-.17f+.1f*v)/(.089f*s))+
                    74*bell((v-.88f-.045f*u)/(.17f*s)));
        spec-=58*bell((v+.08f+.16f*u)/(.079f*s))*(.5f-.5f*refl.z);
        spec-=64*(groove-3)+38*bell(facing/.185f);
        spec=207+(spec-207)*(1.12f-.48f*l.frost);
        if(spec>238)spec=238+16*(1-expf((238-spec)/16));
        return max(33.f,spec);
    }
    // A broad white studio, a large softbox and a pair of tall silver strips.
    float tone=204.f+9*v+8*refl.z+16*y;
    float front=sat(.5f+.8f*refl.z);
    float flags=159*bell((u+.41f+.16f*v)/(.094f*s))+
                124*bell((u-.49f+.13f*v)/(.069f*s))+
                 70*bell((u+.91f-.17f*v)/(.12f*s));
    tone-=flags*front;
    tone-=(1-front)*(95*bell((v+.16f+.095f*u)/(.145f*s))+
                     70*bell((u+.38f-.25f*v)/(.127f*s))+
                     38*bell((u-.57f+.14f*v)/(.24f*s)));
    tone-=45*bell((v+.68f-.105f*u)/(.11f*s));
    float key=71*bell((u+.19f-.17f*v)/(.28f*s))+
              48*bell((v-.52f+.14f*u)/(.29f*s));
    float edge=73*bell((u-.79f+.09f*v)/(.14f*s))+
               44*bell((v+.42f+.08f*u)/(.15f*s))+
               61*bell((u+.77f+.2f*v)/(.11f*s));
    tone+=l.power*(key+l.rim*edge);
    tone=207+(tone-207)*(1.12f-.48f*l.frost);
    tone-=78*groove+55*bell(facing/.21f);
    if(tone>232) tone=232+22*(1-expf((232-tone)/22));
    return max(29.f,tone);
}

struct Frame {
    int w,h,aa;
    float scale,eyeZ;
    const Lights &light;
    vector<float> depth, value;
    Frame(int width,int height,int aa,const Lights& light):
        w(width*aa),h(height*aa),aa(aa),scale(camera85::focalPixels(w,h)),
        // Frame the full turning envelope, not just the first pose.
        eyeZ(hypotf(1,scale/(w*.46f))),light(light),
        depth(w*h),value(w*h){}
    void triangle(const Vertex &a, const Vertex &b, const Vertex &c){
        Vec ab=b.p-a.p,ac=c.p-a.p;
        float det=ab.x*ac.y-ab.y*ac.x;
        if(det<1e-10f)return;
        float inv=1/det;
        int left=max(0,int(ceilf(min({a.p.x,b.p.x,c.p.x})*scale+w*.5f-.5f)));
        int right=min(w-1,int((max({a.p.x,b.p.x,c.p.x}))*scale+w*.5f-.5f));
        int top=max(0,int(ceilf(h*.5f-max({a.p.y,b.p.y,c.p.y})*scale-.5f)));
        int bottom=min(h-1,int(h*.5f-min({a.p.y,b.p.y,c.p.y})*scale-.5f));
        for(int j=top;j<=bottom;j++){
            float y=(h*.5f-j-.5f)/scale, dy=y-a.p.y;
            for(int i=left;i<=right;i++){
                float x=(i+.5f-w*.5f)/scale, dx=x-a.p.x;
                float u=(dx*ac.y-dy*ac.x)*inv;
                float v=(dy*ab.x-dx*ab.y)*inv;
                if(u<-.00001f || v<-.00001f || u+v>1.00001f)continue;
                int index=j*w+i;
                float q=a.p.z+ab.z*u+ac.z*v;
                if(q<=depth[index])continue;
                depth[index]=q;
                // Perspective-correct interpolation using inverse camera distance.
                u*=b.p.z/q;
                v*=c.p.z/q;
                Vec n=(a.n*(1-u-v)+b.n*u+c.n*v).unit();
                float groove=a.groove*(1-u-v)+b.groove*u+c.groove*v;
                value[index]=studio(n,groove,x/q,y/q,Vec{-x,-y,1}.unit(),light);
            }
        }
    }
    void render(const avgvst::Mesh& mesh, float angle, const char* dir,int index){
        fill(depth.begin(),depth.end(),-2.f);
        vector<Vertex> screen;
        screen.reserve(mesh.vertices.size());
        float sn=sinf(angle),cs=cosf(angle);
        auto rotate=[=](float x,float y,float z) -> Vec {
            return {cs*x-sn*y,z,-sn*x-cs*y};
        };
        for(auto& v:mesh.vertices){
            Vec p=rotate(v.x,v.y,v.z)*(1.f/11.7f);
            float q=1/(eyeZ-p.z);
            screen.push_back({{p.x*q,p.y*q,q},rotate(v.nx,v.ny,v.nz),v.groove});
        }
        for(const auto& face:mesh.triangles)
            triangle(screen[face[0]],screen[face[1]],screen[face[2]]);
        vector<unsigned char> data(4*(w/aa)*(h/aa));
        auto dst=data.data();
        for(int j=0;j<h;j+=aa)for(int i=0;i<w;i+=aa){
            int hits=0;
            float total=0;
            for(int y=0;y<aa;y++)for(int x=0;x<aa;x++){
                int k=(j+y)*w+i+x;
                if(depth[k]>-2){total+=clamp(value[k],0.f,255.f);hits++;}
            }
            if(hits){
                float c=total/hits, tint=1-sq(c/255.f);
                dst[0]=roundf(max(0.f,c-.7f*tint));
                dst[1]=roundf(c+.4f*tint);
                dst[2]=roundf(c+2.7f*tint);
                dst[3]=roundf(255.f*hits/(aa*aa));
            }
            dst+=4;
        }
        char name[1024];
        snprintf(name,sizeof(name),"%s/%03d.rgba",dir,index);
        FILE* file=fopen(name,"wb");
        if(!file || fwrite(data.data(),1,data.size(),file)!=data.size())abort();
        fclose(file);
    }
};
}

int main(int argc,char** argv){
    if(argc<15)return 1;
    const auto mesh=avgvst::loadMesh(argv[14]);
    int width=atoi(argv[1]),height=atoi(argv[2]),aa=atoi(argv[3]),count=atoi(argv[4]);
    auto arg=[&](int i,float def){return argc>i?float(atof(argv[i])):def;};
    Lights light{arg(8,1),arg(9,1),arg(10,0),arg(11,0),arg(12,1),arg(13,.25f)};
    atomic<int> next{0};
    auto worker=[&](){
        Frame frame(width,height,aa,light);
        for(int i=next++;i<count;i=next++)
            frame.render(mesh,arg(7,0)+2*pi*i/count,argv[6],i);
    };
    vector<thread> threads;
    for(int i=0;i<min(6,count);i++)threads.emplace_back(worker);
    for(auto& thread:threads) thread.join();
}
