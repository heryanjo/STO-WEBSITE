export function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function authorizeStudioUser(
  db,
  userId,
  rawEmail,
  adminEmail,
  now = Date.now(),
) {
  const email = normalizeEmail(rawEmail);
  const root = normalizeEmail(adminEmail);
  if (!userId || !isEmail(email) || !isEmail(root)) return null;
  if (email === root) {
    await db
      .prepare(
        `INSERT INTO studio_users (email, user_id, created_at, last_seen_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET
      user_id = excluded.user_id, enabled = 1, last_seen_at = excluded.last_seen_at`,
      )
      .bind(email, userId, now, now)
      .run();
    return { id: userId, email, role: "admin" };
  }
  const user = await db
    .prepare("SELECT enabled FROM studio_users WHERE email = ?")
    .bind(email)
    .first();
  if (!user?.enabled) return null;
  const result = await db
    .prepare(
      "UPDATE studio_users SET user_id = ?, last_seen_at = ? WHERE email = ? AND enabled = 1",
    )
    .bind(userId, now, email)
    .run();
  return result.meta.changes ? { id: userId, email, role: "member" } : null;
}
