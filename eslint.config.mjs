import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  // Node's offline renderer and its tests are CommonJS entry points.
  { files: ["scripts/avgvst-menu/**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  globalIgnores([".next/**", "out/**", "public/media/**", "public/a/gallery/demo/jquery.min.js", "public/a/menu/three/dist/**", "generated/**"]),
]);
