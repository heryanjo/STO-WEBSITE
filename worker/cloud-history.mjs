const PAGE_SIZE = 40;
const MAX_ROW_BYTES = 24000;
const encoder = new TextEncoder();

export function providerUrl(value) {
  if (typeof value !== "string" || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function storedRecord(row) {
  return {
    ...JSON.parse(row.record),
    favorite: Boolean(row.favorite),
    archived: Boolean(row.archived),
    updatedAt: row.updated_at,
    provider: "Higgsfield",
    storage: row.archived ? "local-archive" : "provider",
  };
}

export async function readHistory(db, ownerId, cursor) {
  const filter = cursor ? "AND (created_at, id) < (?, ?)" : "";
  const args = cursor
    ? [ownerId, cursor.time, cursor.id, PAGE_SIZE + 1]
    : [ownerId, PAGE_SIZE + 1];
  const scoped = filter.replace("(created_at, id)", "(h.created_at, h.id)");
  const { results } = await db
    .prepare(
      `SELECT h.id, h.record, h.favorite, h.archived, h.created_at, h.updated_at,
    m.bytes AS managed_bytes, m.protected AS keep_forever FROM cloud_history h
    LEFT JOIN managed_media m ON m.owner_id = h.owner_id AND m.history_id = h.id AND m.status = 'ready'
    WHERE h.owner_id = ? AND h.deleted_at IS NULL ${scoped} ORDER BY h.created_at DESC, h.id DESC LIMIT ?`,
    )
    .bind(...args)
    .all();
  const page = results.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    records: page.map((row) => ({
      ...storedRecord(row),
      managedBytes: row.managed_bytes,
      keepForever: Boolean(row.keep_forever),
      ...(row.managed_bytes ? { storage: "r2" } : {}),
    })),
    cursor:
      results.length > PAGE_SIZE
        ? { time: last.created_at, id: last.id }
        : null,
  };
}

export function insertHistory(db, ownerId, row, now = Date.now()) {
  return db
    .prepare(
      `INSERT INTO cloud_history (owner_id, id, request_id, status, record, favorite, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, id) DO NOTHING`,
    )
    .bind(
      ownerId,
      row.id,
      row.requestId ?? null,
      row.status,
      JSON.stringify(row),
      row.favorite ? 1 : 0,
      row.createdAt,
      now,
    );
}

export async function pendingHistory(db, ownerId, requestId) {
  const row = await db
    .prepare(
      `SELECT record FROM cloud_history WHERE owner_id = ? AND request_id = ?
    AND deleted_at IS NULL AND status = 'running' LIMIT 1`,
    )
    .bind(ownerId, requestId)
    .first();
  return row ? JSON.parse(row.record) : null;
}

export async function finalizeHistory(
  db,
  ownerId,
  requestId,
  rows,
  now = Date.now(),
) {
  const writes = rows.map((row) =>
    db
      .prepare(
        `INSERT INTO cloud_history (owner_id, id, request_id, status, record, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cloud_history
      WHERE owner_id = ? AND request_id = ? AND status = 'running' AND deleted_at IS NULL)
    ON CONFLICT(owner_id,id) DO UPDATE SET status = excluded.status, record = excluded.record, updated_at = excluded.updated_at
    WHERE cloud_history.status = 'running' AND cloud_history.deleted_at IS NULL`,
      )
      .bind(
        ownerId,
        row.id,
        requestId,
        row.status,
        JSON.stringify(row),
        row.createdAt,
        now,
        ownerId,
        requestId,
      ),
  );
  writes.push(
    db
      .prepare(
        `UPDATE cloud_history SET deleted_at = ?, record = NULL
    WHERE owner_id = ? AND request_id = ? AND status = 'running' AND deleted_at IS NULL`,
      )
      .bind(now, ownerId, requestId),
  );
  await db.batch(writes);
}

export function importRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const {
    id,
    requestId,
    surface,
    modelId,
    modelLabel,
    prompt,
    ratio,
    meta,
    badge,
    urls,
    status,
    error,
    settings,
    createdAt,
    favorite,
  } = raw;
  if (
    !validId(id) ||
    (requestId != null && !validId(requestId)) ||
    !["image", "video"].includes(surface) ||
    !["running", "completed", "failed"].includes(status) ||
    (status === "running" && !requestId) ||
    !Number.isSafeInteger(createdAt) ||
    createdAt < 0 ||
    createdAt > Date.now() + 86400000 ||
    ![modelId, modelLabel, prompt, ratio, meta].every(
      (value) => typeof value === "string",
    ) ||
    !Array.isArray(urls) ||
    urls.length > 8 ||
    !urls.every(providerUrl)
  )
    return null;
  const record = {
    id,
    requestId,
    surface,
    modelId,
    modelLabel,
    prompt,
    ratio,
    meta,
    badge: typeof badge === "string" ? badge : undefined,
    kind: surface,
    urls,
    status,
    error: typeof error === "string" ? error : undefined,
    art: "#26232d",
    createdAt,
    settings:
      settings && typeof settings === "object" && !Array.isArray(settings)
        ? settings
        : undefined,
    favorite: favorite === true,
  };
  return encoder.encode(JSON.stringify(record)).length <= MAX_ROW_BYTES
    ? record
    : null;
}

function validId(value) {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,150}(?:#[0-9]{1,3})?$/.test(value)
  );
}

const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });

export async function handleHistory(request, db, user) {
  const url = new URL(request.url);
  if (request.method === "GET") {
    const id = url.searchParams.get("beforeId");
    const time = Number(url.searchParams.get("beforeTime"));
    if (id !== null && (!validId(id) || !Number.isSafeInteger(time)))
      return json({ error: "Invalid cursor." }, 400);
    const page = await readHistory(db, user.id, id ? { id, time } : null);
    const accountScope = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`cloud-history:${user.id}`))),
      byte => byte.toString(16).padStart(2, "0")).join("");
    return json({ ...page, accountScope });
  }
  if (request.headers.get("origin") !== url.origin)
    return json({ error: "Invalid origin." }, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return json({ error: "Expected JSON." }, 415);
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "Missing request body." }, 400);
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 600000) {
      await reader.cancel();
      return json({ error: "Request too large." }, 413);
    }
    chunks.push(value);
  }
  const text = await new Blob(chunks).text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }
  if (
    request.method === "POST" &&
    body?.confirmed === true &&
    Array.isArray(body.records) &&
    body.records.length <= 20
  ) {
    const records = body.records.map(importRecord);
    const valid = records.filter(Boolean);
    const result = valid.length
      ? await db.batch(valid.map((row) => insertHistory(db, user.id, row)))
      : [];
    let index = 0;
    return json({
      results: records.map((row) =>
        !row
          ? "invalid"
          : result[index++].meta.changes
            ? "imported"
            : "already-present",
      ),
    });
  }
  if (
    request.method === "PATCH" &&
    Array.isArray(body?.ids) &&
    body.ids.length > 0 &&
    body.ids.length <= 40 &&
    body.ids.every(validId)
  ) {
    const changes = {
      favorite: "favorite = ?",
      archived: "archived = ?",
      delete: "deleted_at = ?, record = NULL",
    };
    const change = Object.hasOwn(changes, body.action)
      ? changes[body.action]
      : null;
    if (
      !change ||
      (body.action !== "delete" && typeof body.value !== "boolean")
    )
      return json({ error: "Invalid action." }, 400);
    const now = Date.now();
    const managedGuard =
      body.action === "delete"
        ? `AND NOT EXISTS (SELECT 1 FROM managed_media m
      WHERE m.owner_id = cloud_history.owner_id AND m.history_id = cloud_history.id AND m.status <> 'deleted')`
        : "";
    const result = await db.batch(
      [...new Set(body.ids)].map((id) =>
        db
          .prepare(
            `UPDATE cloud_history SET ${change}, updated_at = ?
      WHERE owner_id = ? AND id = ? AND deleted_at IS NULL ${managedGuard}`,
          )
          .bind(
            body.action === "delete" ? now : Number(body.value),
            now,
            user.id,
            id,
          ),
      ),
    );
    return json({
      changed: result.reduce((sum, item) => sum + item.meta.changes, 0),
    });
  }
  return json({ error: "Invalid history request." }, 400);
}
