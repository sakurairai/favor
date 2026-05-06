import { defineConfig } from "vite";
import { resolve } from "node:path";
import { copyFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";

const root = resolve(__dirname);
const srcDir = resolve(root, "src");
const publicDir = resolve(root, "public");
const outDir = resolve(root, "dist");

function copyStaticAssets() {
  return {
    name: "copy-static-assets",
    closeBundle() {
      const manifestSrc = resolve(root, "manifest.json");
      const manifestDest = resolve(outDir, "manifest.json");
      copyFileSync(manifestSrc, manifestDest);

      const cssSrc = resolve(srcDir, "styles", "content.css");
      const cssDest = resolve(outDir, "content.css");
      copyFileSync(cssSrc, cssDest);

      if (existsSync(publicDir)) {
        const iconsDir = resolve(publicDir, "icons");
        if (existsSync(iconsDir)) {
          const destIcons = resolve(outDir, "icons");
          mkdirSync(destIcons, { recursive: true });
          for (const file of readdirSync(iconsDir)) {
            copyFileSync(resolve(iconsDir, file), resolve(destIcons, file));
          }
        }
      }
    },
  };
}

export default defineConfig({
  root,
  publicDir: false,
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2022",
    minify: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: {
        background: resolve(srcDir, "background", "index.ts"),
        popup: resolve(root, "popup.html"),
        options: resolve(root, "options.html"),
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === "background") return "background.js";
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: (asset) => {
          if (asset.name?.endsWith(".css"))
            return "assets/[name]-[hash][extname]";
          return "assets/[name]-[hash][extname]";
        },
      },
    },
  },
  plugins: [copyStaticAssets()],
});
