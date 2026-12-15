import handler from "vinext/server/fetch-handler";
import type { D1Database } from "@cloudflare/workers-types";
import manifest from "../src/app/manifest";
import { handleTemplates } from "./templates.mjs";
import { authorizeStudioUser } from "./access.mjs";
import { handleAdmin } from "./admin.mjs";
import { handleHistory } from "./cloud-history.mjs";
import { handleStorageAdmin } from "./storage-admin.mjs";
import { copyManagedMedia, downloadManagedMedia, opportunisticCleanup, removeManagedMedia } from "./managed-storage.mjs";

const loginPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="theme-color" content="${manifest().theme_color}"><title>Sign in · Black Owl AI Studio</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;background:linear-gradient(0deg,#080a10ec,#080a1070),url('/scenes/scene-3.webp') center/cover,#181920;color:#fff;font:16px system-ui;text-align:center}main{padding:2rem}img{width:76px}h1{font:clamp(2.4rem,7vw,4.5rem) Georgia,serif;margin:1.3rem 0 .7rem}p{color:#e7e0d5;margin:0 0 2rem}a{display:inline-block;padding:.9rem 1.5rem;border-radius:2rem;background:#eddaae;color:#211a10;text-decoration:none;font-weight:600}</style>
<main><img src="/brand/bo-mark-sm.png" alt=""><h1>Black Owl AI Studio</h1><p>Sign in to ChatGPT with a Google account that uses an allowed email.</p><a target="_top" href="/signin-with-chatgpt?return_to=%2F">Sign in with ChatGPT</a></main></html>`;

export default {
  async fetch(request: Request, env: Parameters<typeof handler.fetch>[1] & { DB: D1Database; STUDIO_ADMIN_EMAIL: string }, ctx: Parameters<typeof handler.fetch>[2]) {
    const path = new URL(request.url).pathname;
    if (path === "/manifest.webmanifest" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : JSON.stringify(manifest()), {
        headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=300" },
      });
    }
    const user = request.headers.get("oai-authenticated-user-id");
    if (!user) {
      if (request.method === "GET" && path === "/") {
        return new Response(loginPage, {headers: {"content-type": "text/html; charset=utf-8", "cache-control": "private, no-store"}});
      }
      return Response.json({error: "Sign in required."}, {status: 401, headers: {"cache-control": "no-store"}});
    }
    const member = await authorizeStudioUser(env.DB, user,
      request.headers.get("oai-authenticated-user-email"), env.STUDIO_ADMIN_EMAIL);
    if (!member) {
      const message = "This email is not on the access list. Ask your administrator to add the email on your ChatGPT account.";
      if (request.method !== "GET" || path.startsWith("/api/")) {
        return Response.json({ error: message }, { status: 403, headers: { "cache-control": "no-store" } });
      }
      return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access restricted · Black Owl</title><body style="background:#10121a;color:#f6eedf;font:18px system-ui;padding:8vw"><main><h1>Access restricted</h1><p>${message}</p><a style="color:#eddaae" target="_top" href="/signout-with-chatgpt?return_to=%2F">Switch account</a></main></body></html>`,
        { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
    }
    if (path === "/api/admin/storage" || path.startsWith("/api/admin/storage/")) {
      return handleStorageAdmin(request, env.DB, member, env);
    }
    if (path === "/api/admin" || path.startsWith("/api/admin/")) {
      return handleAdmin(request, env.DB, member, env.STUDIO_ADMIN_EMAIL);
    }
    if (path === "/api/history") {
      if (request.method === "GET") ctx.waitUntil(opportunisticCleanup(env.DB, env).catch(() => {}));
      return handleHistory(request, env.DB, member);
    }
    if (path === "/api/history/media") {
      const url = new URL(request.url);
      const id = url.searchParams.get("id");
      const responseHeaders = { "cache-control": "private, no-store", "referrer-policy": "no-referrer" };
      if (!id || id.length > 155) return Response.json({ error: "Invalid media ID." }, { status: 400, headers: responseHeaders });
      try {
        if (request.method === "POST" && request.headers.get("origin") === url.origin) {
          await copyManagedMedia(env.DB, env, member.id, id, true);
          return Response.json({ saved: true }, { headers: responseHeaders });
        }
        if (request.method === "DELETE" && request.headers.get("origin") === url.origin) {
          await removeManagedMedia(env.DB, env, member.id, id);
          return Response.json({ deleted: true }, { headers: responseHeaders });
        }
        if (request.method === "GET") {
          const download = await downloadManagedMedia(env.DB, env, member.id, id);
          if (download) return new Response(null, { status: 303, headers: { ...responseHeaders, location: download } });
        }
        return Response.json({ error: "Managed file unavailable." }, { status: 404, headers: responseHeaders });
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : "Storage unavailable." }, { status: 409, headers: responseHeaders });
      }
    }
    if ((path === "/admin" || path.startsWith("/admin/")) && member.role !== "admin") {
      return new Response("Administrator access required.", { status: 403, headers: { "cache-control": "no-store" } });
    }
    if (path === "/api/templates" || path.startsWith("/api/templates/")) {
      return handleTemplates(request, env.DB, member.id);
    }
    const response = await handler.fetch(request, env, ctx);
    response.headers.set("cache-control", "private, no-store");
    return response;
  },
};
