import handler from "vinext/server/fetch-handler";
import type { D1Database } from "@cloudflare/workers-types";
import { handleTemplates } from "./templates.mjs";

const loginPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · Black Owl AI Studio</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;background:linear-gradient(0deg,#080a10ec,#080a1070),url('/scenes/scene-3.webp') center/cover,#181920;color:#fff;font:16px system-ui;text-align:center}main{padding:2rem}img{width:76px}h1{font:clamp(2.4rem,7vw,4.5rem) Georgia,serif;margin:1.3rem 0 .7rem}p{color:#e7e0d5;margin:0 0 2rem}a{display:inline-block;padding:.9rem 1.5rem;border-radius:2rem;background:#eddaae;color:#211a10;text-decoration:none;font-weight:600}</style>
<main><img src="/brand/bo-mark-sm.png" alt=""><h1>Black Owl AI Studio</h1><p>Sign in to open your studio and saved prompts.</p><a target="_top" href="/signin-with-chatgpt?return_to=%2F">Sign in with ChatGPT</a></main></html>`;

export default {
  async fetch(request: Request, env: Parameters<typeof handler.fetch>[1] & { DB: D1Database }, ctx: Parameters<typeof handler.fetch>[2]) {
    const path = new URL(request.url).pathname;
    const user = request.headers.get("oai-authenticated-user-id");
    if (path === "/api/templates" || path.startsWith("/api/templates/")) {
      return handleTemplates(request, env.DB, user);
    }
    if (!user) {
      if (request.method === "GET" && path === "/") {
        return new Response(loginPage, {headers: {"content-type": "text/html; charset=utf-8", "cache-control": "private, no-store"}});
      }
      return Response.json({error: "Sign in required."}, {status: 401, headers: {"cache-control": "no-store"}});
    }
    return handler.fetch(request, env, ctx);
  },
};
