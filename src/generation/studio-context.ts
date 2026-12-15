import { headers } from "next/headers";
import { authorizeStudioUser } from "../../worker/access.mjs";

export async function getStudioContext() {
  if (process.env.NEXT_PUBLIC_STO_SITES !== "1") return null;
  const { env } = await import("cloudflare:workers");
  const requestHeaders = await headers();
  const user = await authorizeStudioUser(
    env.DB,
    requestHeaders.get("oai-authenticated-user-id"),
    requestHeaders.get("oai-authenticated-user-email"),
    env.STUDIO_ADMIN_EMAIL,
  );
  if (!user) throw new Error("This email is not on the studio access list.");
  return { db: env.DB, user };
}
