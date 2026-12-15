import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";
import vinext from "vinext";
import { sites } from "./scripts/vite/sites-vite-plugin";

export default defineConfig({
  define: { "process.env.NEXT_PUBLIC_STO_SITES": JSON.stringify("1") },
  plugins: [
    vinext(),
    sites(),
    cloudflare({
      inspectorPort: false,
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      configPath: "./wrangler.jsonc",
    }),
  ],
});
