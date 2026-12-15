import { isEmail, normalizeEmail } from "./access.mjs";
import { monthRange, readStatistics } from "./statistics.mjs";

const responseHeaders = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};
const json = (data, status = 200) =>
  Response.json(data, { status, headers: responseHeaders });

export async function handleAdmin(request, db, user, adminEmail) {
  if (user?.role !== "admin")
    return json({ error: "Administrator access required." }, 403);
  const url = new URL(request.url);
  if (url.pathname === "/api/admin" && request.method === "GET") {
    const month =
      url.searchParams.get("month") ??
      new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    try {
      monthRange(month);
    } catch {
      return json({ error: "Choose a valid month." }, 400);
    }
    return json({
      ...(await readStatistics(db, month)),
      adminEmail: normalizeEmail(adminEmail),
    });
  }
  if (url.pathname !== "/api/admin/users")
    return json({ error: "Page not found." }, 404);
  if (!["POST", "PATCH"].includes(request.method))
    return json({ error: "Unsupported method." }, 405);
  if (request.headers.get("origin") !== url.origin)
    return json({ error: "Invalid origin." }, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return json({ error: "Expected JSON." }, 415);
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  if (!isEmail(email))
    return json({ error: "Enter a valid email." }, 400);
  if (request.method === "POST") {
    await db
      .prepare(
        `INSERT INTO studio_users (email, created_at) VALUES (?, ?)
      ON CONFLICT(email) DO UPDATE SET enabled = 1`,
      )
      .bind(email, Date.now())
      .run();
    return json({ email, enabled: true });
  }
  if (email === normalizeEmail(adminEmail))
    return json({ error: "The primary administrator must keep access." }, 409);
  if (typeof body.enabled !== "boolean")
    return json({ error: "Invalid access status." }, 400);
  const result = await db
    .prepare("UPDATE studio_users SET enabled = ? WHERE email = ?")
    .bind(body.enabled ? 1 : 0, email)
    .run();
  return result.meta.changes
    ? json({ email, enabled: body.enabled })
    : json({ error: "Email is not registered." }, 404);
}
