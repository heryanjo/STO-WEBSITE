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
    return json({ error: "Akses admin diperlukan." }, 403);
  const url = new URL(request.url);
  if (url.pathname === "/api/admin" && request.method === "GET") {
    const month =
      url.searchParams.get("month") ??
      new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    try {
      monthRange(month);
    } catch {
      return json({ error: "Pilih bulan yang valid." }, 400);
    }
    return json({
      ...(await readStatistics(db, month)),
      adminEmail: normalizeEmail(adminEmail),
    });
  }
  if (url.pathname !== "/api/admin/users")
    return json({ error: "Halaman tidak ditemukan." }, 404);
  if (!["POST", "PATCH"].includes(request.method))
    return json({ error: "Metode tidak didukung." }, 405);
  if (request.headers.get("origin") !== url.origin)
    return json({ error: "Origin tidak valid." }, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return json({ error: "Diperlukan JSON." }, 415);
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  if (!isEmail(email))
    return json({ error: "Masukkan alamat email yang valid." }, 400);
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
    return json({ error: "Akses admin utama harus tetap aktif." }, 409);
  if (typeof body.enabled !== "boolean")
    return json({ error: "Status akses tidak valid." }, 400);
  const result = await db
    .prepare("UPDATE studio_users SET enabled = ? WHERE email = ?")
    .bind(body.enabled ? 1 : 0, email)
    .run();
  return result.meta.changes
    ? json({ email, enabled: body.enabled })
    : json({ error: "Email belum terdaftar." }, 404);
}
