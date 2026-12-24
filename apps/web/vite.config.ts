import { defineConfig } from "vite";

const apiPort = process.env.PORT ?? "3000";

export default defineConfig({
  server: {
    // By default, Vite serves any file of the repo under /@fs/. Only what the app needs, and never the answers.
    fs: {
      allow: [".", "../../node_modules", "../../packages/course-pack", "../../packages/api-types"],
      // Replaces Vite's own list, so it is repeated here.
      deny: [
        "**/solutions/**",
        // The links of node_modules lead to every package of the repo.
        "**/node_modules/@boussole/{api,db,evals,harness}/**",
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
      ],
    },
    // Same origin as the API for the browser: the session cookie and the CSRF check work unchanged.
    // The prefix keeps API routes and page addresses apart.
    proxy: {
      "^/api/": { target: `http://127.0.0.1:${apiPort}`, rewrite: (path) => path.replace(/^\/api/, "") },
    },
  },
});
