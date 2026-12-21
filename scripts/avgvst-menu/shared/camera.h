#pragma once
#include <algorithm>

// Match Blender's AUTO sensor fit and Three.js setFocalLength with filmGauge 36.
// All current frames are portrait. Keep the 36 mm gate on the longer axis.
// Use the supersampled dimensions for rasterization and native size for ray tracing.
namespace camera85 {
constexpr double lensMm = 85.0;
constexpr double sensorMm = 36.0;
constexpr double focalPixels(int width, int height) {
    return std::max(width, height) * lensMm / sensorMm;
}
}
