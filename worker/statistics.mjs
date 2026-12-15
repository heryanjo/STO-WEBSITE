export const TERMINAL_STATUSES = ["completed", "failed", "nsfw", "canceled"];

export async function beginGeneration(db, user, model, now = Date.now(), id = crypto.randomUUID()) {
  const result = await db
    .prepare(
      `INSERT INTO studio_generations
    (id, owner_id, email, model_id, kind, status, created_at)
    SELECT ?, ?, ?, ?, ?, 'submitting', ? WHERE (SELECT COUNT(*) FROM studio_generations
      WHERE owner_id = ? AND created_at >= ?) < 24
    ON CONFLICT(id) DO NOTHING`,
    )
    .bind(id, user.id, user.email, model.id, model.surface, now, user.id, now - 60000)
    .run();
  return result.meta.changes ? id : null;
}

export async function acceptGeneration(db, id, requestId, history = []) {
  const statement = () => {
    const update = db
      .prepare(
        "UPDATE studio_generations SET request_id = ?, status = 'queued' WHERE id = ? AND request_id IS NULL",
      )
      .bind(requestId, id);
    return history.length ? db.batch([update, ...history]) : update.run();
  };
  try {
    await statement();
  } catch {
    // Retrying this assignment is safe after an interrupted database response.
    await statement();
  }
}

export async function rejectGeneration(db, id, definitive) {
  await db
    .prepare(
      "UPDATE studio_generations SET status = ? WHERE id = ? AND request_id IS NULL",
    )
    .bind(definitive ? "failed" : "unconfirmed", id)
    .run();
}

export async function checkRequestOwner(db, userId, requestId) {
  const row = await db
    .prepare("SELECT owner_id FROM studio_generations WHERE request_id = ?")
    .bind(requestId)
    .first();
  return !row || row.owner_id === userId;
}

export async function recordGenerationStatus(
  db,
  userId,
  requestId,
  status,
  now = Date.now(),
) {
  const terminal = TERMINAL_STATUSES.includes(status.status);
  const imageCount =
    status.status === "completed"
      ? new Set((status.images ?? []).map((image) => image.url)).size
      : 0;
  const videoCount = status.status === "completed" && status.video?.url ? 1 : 0;
  await db
    .prepare(
      `UPDATE studio_generations SET status = ?, image_count = ?, video_count = ?, completed_at = ?
    WHERE request_id = ? AND owner_id = ? AND status NOT IN ('completed', 'failed', 'nsfw', 'canceled')`,
    )
    .bind(
      status.status,
      imageCount,
      videoCount,
      terminal ? now : null,
      requestId,
      userId,
    )
    .run();
}

export async function recordUploadRequest(db, userId, contentType) {
  await db
    .prepare(
      "INSERT INTO studio_uploads (id, owner_id, content_type, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(crypto.randomUUID(), userId, contentType, Date.now())
    .run();
}

export function monthRange(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Invalid month.");
  const [year, index] = month.split("-").map(Number);
  if (year < 2000 || year > 2100) throw new Error("Invalid month.");
  const offset = 7 * 60 * 60 * 1000;
  return {
    start: Date.UTC(year, index - 1, 1) - offset,
    end: Date.UTC(year, index, 1) - offset,
    days: new Date(Date.UTC(year, index, 0)).getUTCDate(),
  };
}

const counts = `COUNT(*) AS requests, COALESCE(SUM(image_count), 0) AS images,
  COALESCE(SUM(video_count), 0) AS videos,
  COALESCE(SUM(status = 'completed'), 0) AS completed,
  COALESCE(SUM(status IN ('failed', 'nsfw', 'canceled')), 0) AS failed,
  COALESCE(SUM(status NOT IN ('completed', 'failed', 'nsfw', 'canceled')), 0) AS pending`;

export async function readStatistics(db, month) {
  const { start, end, days } = monthRange(month);
  const statements = [
    db.prepare(
      `SELECT ${counts}, MIN(created_at) AS first_recorded_at FROM studio_generations`,
    ),
    db
      .prepare(
        `SELECT ${counts} FROM studio_generations WHERE created_at >= ? AND created_at < ?`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch', '+7 hours') AS day, ${counts}
      FROM studio_generations WHERE created_at >= ? AND created_at < ? GROUP BY day ORDER BY day`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT model_id, kind, ${counts} FROM studio_generations
      WHERE created_at >= ? AND created_at < ? GROUP BY model_id, kind ORDER BY requests DESC, model_id`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT email, ${counts} FROM studio_generations
      WHERE created_at >= ? AND created_at < ? GROUP BY email ORDER BY requests DESC, email`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT id, request_id, email, model_id, kind, status, image_count, video_count, created_at
      FROM studio_generations WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC, id LIMIT 100`,
      )
      .bind(start, end),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM prompt_templates) AS templates,
      (SELECT COUNT(*) FROM studio_users WHERE enabled = 1) AS active_users,
      (SELECT COUNT(*) FROM studio_users) AS registered_users,
      (SELECT COUNT(*) FROM studio_uploads WHERE created_at >= ? AND created_at < ?) AS upload_requests`,
      )
      .bind(start, end),
    db.prepare(`SELECT u.email, u.enabled, u.created_at, u.last_seen_at,
      (SELECT COUNT(*) FROM prompt_templates p WHERE p.owner_id = u.user_id) AS templates
      FROM studio_users u ORDER BY u.created_at, u.email`),
  ];
  const result = await db.batch(statements);
  const daily = new Map(result[2].results.map((row) => [row.day, row]));
  return {
    month,
    timezone: "Asia/Jakarta",
    totals: result[0].results[0],
    monthly: result[1].results[0],
    daily: Array.from({ length: days }, (_, day) => {
      const date = `${month}-${String(day + 1).padStart(2, "0")}`;
      return (
        daily.get(date) ?? {
          day: date,
          requests: 0,
          images: 0,
          videos: 0,
          completed: 0,
          failed: 0,
          pending: 0,
        }
      );
    }),
    models: result[3].results,
    users: result[4].results,
    recent: result[5].results,
    inventory: result[6].results[0],
    members: result[7].results,
  };
}
