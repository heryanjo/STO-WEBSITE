declare module "cloudflare:workers" {
  export function waitUntil(promise: Promise<unknown>): void;
  export const env: {
    DB: import("@cloudflare/workers-types").D1Database;
    STUDIO_ADMIN_EMAIL: string;
  };
}
