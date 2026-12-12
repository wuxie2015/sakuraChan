import { defineConfig, loadEnv } from "vite";
import path from "node:path";
import { dialogueMiddleware } from "./server/gemini-live.js";
import { localBehaviorMiddleware } from "./server/local-behavior.js";
import { mountLiveInterpretation } from "./server/live-interpretation.js";

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), 'GEMINI_');
  const key = (process.env.GEMINI_API_KEY || env.GEMINI_API_KEY || '').trim();
  const mount = server => {
    server.middlewares.use(localBehaviorMiddleware());
    server.middlewares.use(dialogueMiddleware(key));
    mountLiveInterpretation(server.httpServer, key);
  };
  return {
    base: './',
    plugins: [{name: 'silk-dialogue', configureServer: mount, configurePreviewServer: mount}],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(process.cwd(), 'index.html'),
          behavior: path.resolve(process.cwd(), 'behavior.html'),
        },
        output: {manualChunks: {three: ['three']}},
      },
    },
  };
});
