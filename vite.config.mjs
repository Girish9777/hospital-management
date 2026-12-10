import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

function privateSourceGuard() {
  function install(server) {
    server.middlewares.use((req, res, next) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
      catch { res.statusCode = 400; res.end("Invalid URL."); return; }
      if (/^\/(?:server|tests|scripts|docs|data)(?:\/|$)/i.test(pathname) || /^\/\.(?:git|env)(?:[./]|$)/i.test(pathname) || /^\/package(?:-lock)?\.json$/i.test(pathname)) {
        res.statusCode = 404; res.end("Not found."); return;
      }
      next();
    });
  }
  return { name: "private-source-guard", configureServer: install, configurePreviewServer: install };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    root: "frontend",
    envDir: "..",
    plugins: [privateSourceGuard(), react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      fs: { allow: [path.resolve("frontend"), path.resolve("node_modules")] },
      proxy: {
        "/api": {
          target:
            env.API_PROXY_TARGET || `http://127.0.0.1:${env.PORT || 3000}`,
          changeOrigin: true,
        },
      },
    },
    build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  };
});
