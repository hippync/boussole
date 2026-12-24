import { defineConfig } from "vite";

const apiPort = process.env.PORT ?? "3000";

export default defineConfig({
  server: {
    // Same origin as the API for the browser: the session cookie and the CSRF check work unchanged.
    // The prefix keeps API routes and page addresses apart.
    proxy: {
      "^/api/": { target: `http://127.0.0.1:${apiPort}`, rewrite: (path) => path.replace(/^\/api/, "") },
    },
  },
});
