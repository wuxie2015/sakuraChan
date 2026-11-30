import { defineConfig, loadEnv } from "vite";
import { dialogueMiddleware } from "./server/gemini-live.js";

import { mountLiveInterpretation } from "./server/live-interpretation.js";

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), 'GEMINI_');
  const key = (process.env.GEMINI_API_KEY || env.GEMINI_API_KEY || '').trim();
  const mount = server => {
    server.middlewares.use(dialogueMiddleware(key));
    mountLiveInterpretation(server.httpServer, key);
  };
  return {
    plugins: [{name: 'silk-dialogue', configureServer: mount, configurePreviewServer: mount}],
    build: {
      rollupOptions: {output: {manualChunks: {three: ['three']}}},
    },
  };
});
