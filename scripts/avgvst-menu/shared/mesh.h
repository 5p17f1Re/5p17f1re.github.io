#pragma once
#include <array>
#include <cstdint>
#include <fstream>
#include <stdexcept>
#include <vector>

// Evaluated Blender mesh at frame 1. Right-handed Z-up, millimetres.
// A point attribute carries the small-scale contact shading for the studio.
namespace avgvst {
struct Vertex { float x, y, z, nx, ny, nz, groove; };
using Triangle = std::array<uint32_t, 3>;
struct Mesh { std::vector<Vertex> vertices; std::vector<Triangle> triangles; };
inline Mesh loadMesh(const char* path) {
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    auto bytes=file.tellg();
    file.seekg(0);
    uint32_t header[3]={};
    file.read(reinterpret_cast<char*>(header), sizeof(header));
    auto n=header[1], m=header[2];
    if(!file || header[0]!=0x31475641 || !n || !m ||
       bytes!=std::streamoff(sizeof(header)+sizeof(Vertex)*n+sizeof(Triangle)*m))
        throw std::runtime_error("Missing or invalid Blender mesh. Run blender.py export.");
    Mesh mesh;
    mesh.vertices.resize(n);
    mesh.triangles.resize(m);
    file.read(reinterpret_cast<char*>(mesh.vertices.data()), n*sizeof(Vertex));
    file.read(reinterpret_cast<char*>(mesh.triangles.data()), m*sizeof(Triangle));
    if(!file) throw std::runtime_error("Truncated Blender mesh");
    for(const auto& face:mesh.triangles)
        for(auto index:face) if(index>=n) throw std::runtime_error("Bad mesh index");
    return mesh;
}
}
