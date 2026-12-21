// AVGVST, single bugle-bead ring. Orthographic software rasterizer.
// The spindle follows local +Y. The camera looks slightly down into the ring.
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
constexpr float pitch = 26.0f*pi/180;
constexpr float height = .27f, bore = .866f, fillet = .018f;
constexpr int ribs = 36, segments = 32;
struct Vec {
    float x,y,z;
    Vec operator*(float s) const {return {x*s,y*s,z*s};}
    Vec operator+(Vec p) const {return {x+p.x,y+p.y,z+p.z};}
    Vec operator-(Vec p) const {return {x-p.x,y-p.y,z-p.z};}
    float length2() const {return x*x+y*y+z*z;}
    Vec unit() const {return *this*(1.f/sqrtf(length2()));}
};
Vec camera(Vec p){
    const float s = sinf(pitch), c = cosf(pitch);
    return {p.x,c*p.y-s*p.z,s*p.y+c*p.z};
}
inline float sq(float x){return x*x;}
inline float sat(float x){return clamp(x,0.f,1.f);}
inline float bell(float x){return expf(-x*x);}
struct Lights {
    float power,size,x,y,rim,frost;
};

// Recessed maker's mark. The coordinates live on the inside wall of the ring.
float engraving(float u, float v) {
    if (fabsf(u)>.4f || fabsf(v)>.18f) return 0;
    float x = u*7.6f, y = v*7.6f;
    float distance=10;
    auto line = [&](float ax,float ay,float bx,float by){
        float dx=bx-ax,dy=by-ay;
        float t=sat(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy));
        distance=min(distance,sqrtf(sq(x-ax-t*dx)+sq(y-ay-t*dy)));
    };
    auto oval = [&](float cx,float cy,float rx,float ry){
        distance=min(distance,ry*fabsf(sqrtf(sq((x-cx)/rx)+sq((y-cy)/ry))-1));
    };
    oval(-2.01f,.04f,.35f,.34f); line(-1.64f,.4f,-1.64f,-.3f);
    oval(-1.08f,.1f,.29f,.29f); oval(-1.08f,-.67f,.4f,.24f);
    line(-1.08f,-.19f,-1.08f,-.43f);
    oval(-.07f,.19f,.29f,.29f); line(.22f,.19f,.16f,-.18f);
    line(.16f,-.18f,-.02f,-.34f);line(-.02f,-.34f,-.34f,-.26f);
    line(.5f,.28f,.67f,.45f);line(.67f,.45f,.99f,.45f);
    line(.99f,.45f,1.1f,.27f);line(1.1f,.27f,1.03f,.1f);
    line(1.03f,.1f,.5f,-.32f);line(.5f,-.32f,1.12f,-.32f);
    line(2.03f,.45f,1.48f,.45f);line(1.48f,.45f,1.43f,.07f);
    line(1.43f,.07f,1.85f,.1f);line(1.85f,.1f,2.f,-.01f);
    line(2.f,-.01f,1.97f,-.26f);line(1.97f,-.26f,1.76f,-.35f);
    line(1.76f,-.35f,1.44f,-.24f);
    return sat((.112f-distance)*15.f);
}

struct Vertex { Vec p,n,uv; };
struct Mesh {
    // Sweep each rib's circular arc into the rounded, continuous lips of the band.
    static constexpr int corners=6, rows=2*(2*corners+6);
    using Slice=array<Vertex,rows>;
    Slice column(int i, float phase) const {
        float theta=2*pi*(i/float(segments*ribs));
        float a=2*pi*((i%segments)/float(segments)-.5f)/ribs;
        float sn=sinf(theta+phase), cs=cosf(theta+phase);
        Vec radial{sn,0,cs}, tangent{cs,0,-sn}, up{0,1,0};
        constexpr float center=.889f, radius=1-center;
        float h=center*sinf(a), d=sqrtf(radius*radius-h*h);
        float r=center*cosf(a)+d;
        Vec outer=(radial*d+tangent*h).unit();
        if (i%segments==0) outer=radial;
        Slice slice{};
        int row=0;
        auto put = [&](float distance,float y,Vec n,float inner=0.f){
            slice[row++]={camera(radial*distance+up*y),camera(n.unit()),{theta,y,inner}};
        };
        auto half = [&](float sign){
            // A slight crown across the height softens the long vertical highlights.
            put(r,0,outer);
            put(r-.001f,sign*.15f,outer+up*(sign*.016f));
            for(int j=0;j<=corners;j++){
                float b=j*pi/(2*corners),s=sinf(b),c=cosf(b);
                put(r-.003f-fillet*(1-c),sign*(height-fillet+fillet*s),
                    outer*c+up*(sign*(s+.026f*c)));
            }
            put((r+bore)*.5f,sign*(height+.002f),up*sign);
            for(int j=corners;j>=0;j--){
                float b=j*pi/(2*corners),s=sinf(b),c=cosf(b);
                put(bore+fillet*(1-c),sign*(height-fillet+fillet*s),
                    radial*(-c)+up*(sign*s),c*c);
            }
            put(bore-.002f,0,radial*(-1),1);
        };
        half(1);
        half(-1);
        reverse(slice.begin()+rows/2,slice.end());
        return slice;
    }
};

float studio(Vec n, Vec uv, float x, float y, const Lights& l) {
    Vec refl=n*(2*n.z)-Vec{0,0,1};
    float u=refl.x+.14f*x-.24f*l.x+.08f*y;
    float v=refl.y+.09f*y-.26f*l.y;
    float s=l.size*(.8f+.8f*l.frost);
    // White sweep, toplight and opposing strip boxes, with negative fill cards.
    float tone=205.f+15*v+11*refl.z+6*y;
    tone-=77*bell((u+.72f+.17f*v)/(.15f*s))*(.55f+.45f*refl.z);
    tone-=99*bell((u-.38f+.21f*v)/(.135f*s))*(.6f+.4f*refl.z);
    tone-=115*bell((v+.04f+.13f*u)/(.13f*s))*(.39f-.61f*refl.z);
    tone-=62*bell((u+.08f-.12f*v)/(.23f*s))*(.5f-.5f*refl.z);
    float key=58*bell((u+.22f-.13f*v)/(.38f*s))+
              48*bell((v-.52f+.14f*u)/(.36f*s));
    float edge=51*bell((u-.76f+.09f*v)/(.17f*s))+
               44*bell((v+.40f+.08f*u)/(.14f*s))+
               32*bell((u+.81f+.2f*v)/(.052f*s));
    tone+=l.power*(key+l.rim*edge);
    // The top face sees the white ceiling with a narrow flag off to the left.
    Vec upright=camera({0,1,0});
    float cap=n.y*upright.y+n.z*upright.z;
    float card=201+20*x+9*y+42*l.power*bell((x+.48f-.24f*l.x+.08f*y)/(.37f*s))
               -32*bell((x+.90f)/(.087f*s))+17*l.power*bell((x-.51f)/(.21f*s));
    tone+=(card-tone)*sat((cap-.955f)/.042f);
    tone=207+(tone-207)*(1.1f-.48f*l.frost);

    if (uv.z>0) {
        float local=uv.x-pi;
        float t=uv.y*1320.f+1.6f*sinf(local*9);
        float brush=(sinf(t)+sinf(t*1.786f+local*4)+sinf(t*.614f))*2.2f;
        float inner=197+brush+12*uv.y-19*x*x+22*l.power*bell((x+.48f-.2f*l.x)/(.24f*s))
                    +28*l.power*bell((x-.3f-.2f*l.x)/(.29f*s))-24*bell((x+.13f)/.22f);
        inner-=32*bell((uv.y-height+.022f)/.022f)+29*bell((uv.y+height-.022f)/.018f);
        float mark=engraving(-local,uv.y-.068f);
        if (mark>0) {
            float highlight=engraving(-local+.005f,uv.y-.073f);
            inner+=-40*mark+110*(mark-highlight);
        }
        tone+=(inner-tone)*uv.z*.93f;
    }
    return tone;
}

struct Frame {
    int w,h,aa;
    float scale;
    const Lights &light;
    vector<float> depth, value;
    Frame(int width,int height,int aa,bool nav,const Lights& light):
        w(width*aa),h(height*aa),aa(aa),scale(w*(nav?.445f:.451f)),light(light),
        depth(w*h),value(w*h){}
    void triangle(const Vertex &a, const Vertex &b, const Vertex &c){
        Vec ab=b.p-a.p,ac=c.p-a.p;
        float det=ab.x*ac.y-ab.y*ac.x;
        if(fabsf(det)<1e-10f)return;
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
                float z=a.p.z+ab.z*u+ac.z*v;
                if(z<=depth[index])continue;
                depth[index]=z;
                Vec n=(a.n*(1-u-v)+b.n*u+c.n*v).unit();
                Vec uv=a.uv*(1-u-v)+b.uv*u+c.uv*v;
                value[index]=studio(n,uv,x,y,light);
            }
        }
    }
    void render(float angle, const char* dir,int index){
        fill(depth.begin(),depth.end(),-2.f);
        Mesh mesh;
        auto prev=mesh.column(0,angle);
        for(int i=1;i<=ribs*segments;i++){
            auto curr=mesh.column(i,angle);
            for(int j=1;j<Mesh::rows;j++){
                triangle(prev[j-1],prev[j],curr[j]);
                triangle(curr[j],curr[j-1],prev[j-1]);
            }
            prev=curr;
        }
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
                dst[0]=roundf(c-.7f*tint);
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
    if(argc<7)return 1;
    int width=atoi(argv[1]),height=atoi(argv[2]),aa=atoi(argv[3]),count=atoi(argv[4]);
    bool nav=atoi(argv[5])!=0;
    auto arg=[&](int i,float def){return argc>i?float(atof(argv[i])):def;};
    Lights light{arg(8,1),arg(9,1),arg(10,0),arg(11,0),arg(12,1),arg(13,.25f)};
    atomic<int> next{0};
    auto worker=[&](){
        Frame frame(width,height,aa,nav,light);
        for(int i=next++;i<count;i=next++)
            frame.render(arg(7,0)+2*pi*i/count,argv[6],i);
    };
    vector<thread> threads;
    for(int i=0;i<min(6,count);i++)threads.emplace_back(worker);
    for(auto& thread:threads) thread.join();
}
