import { AwsClient } from "aws4fetch";
import { providerUrl } from "./cloud-history.mjs";

export const MAX_CAPACITY = 8_000_000_000;
const MAX_FILE = 24 * 1024 * 1024;
const CLASS_LIMITS = { A: 25000, B: 100000 };
const PUBLIC_MEDIA =
  /^(image\/(?:avif|jpeg|png|gif|webp)|video\/(?:mp4|webm))$/;

export async function storageSettings(db) {
  const row = await db
    .prepare("SELECT value FROM studio_configuration WHERE key = 'storage'")
    .first();
  return row
    ? JSON.parse(row.value)
    : {
        mode: "Free",
        limit: MAX_CAPACITY,
        retentionDays: 7,
        autoCleanup: true,
      };
}

export function r2Client(env) {
  const account = env.STUDIO_R2_ACCOUNT_ID;
  const bucket = env.STUDIO_R2_BUCKET;
  if (
    !/^[a-f0-9]{32}$/.test(account ?? "") ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket ?? "") ||
    !env.STUDIO_R2_ACCESS_KEY_ID ||
    !env.STUDIO_R2_SECRET_ACCESS_KEY
  )
    return null;
  const endpoint = `https://${account}.r2.cloudflarestorage.com/${bucket}`;
  const client = new AwsClient({
    accessKeyId: env.STUDIO_R2_ACCESS_KEY_ID,
    secretAccessKey: env.STUDIO_R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
    retries: 0,
  });
  return {
    endpoint,
    fetch: (key, options) =>
      client.fetch(key ? `${endpoint}/${key}` : endpoint, {
        ...options,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      }),
    async download(key) {
      return (
        await client.sign(`${endpoint}/${key}?X-Amz-Expires=120`, {
          aws: { signQuery: true },
        })
      ).url;
    },
  };
}

async function charge(db, kind) {
  const month = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
  const result = await db
    .prepare(
      `INSERT INTO storage_operations (month, kind, used) VALUES (?, ?, 1)
    ON CONFLICT(month, kind) DO UPDATE SET used = used + 1 WHERE used < ?`,
    )
    .bind(month, kind, CLASS_LIMITS[kind])
    .run();
  if (!result.meta.changes)
    throw new Error("The monthly storage operation budget has been reached.");
}

function allowedSource(raw, env) {
  if (!providerUrl(raw)) return null;
  const url = new URL(raw);
  const allowed = new Set(
    (env.STUDIO_MEDIA_CDN_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase()),
  );
  return !url.port &&
    allowed.has(url.hostname) &&
    /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) &&
    !/\.(localhost|local|internal|test|invalid)$/.test(url.hostname)
    ? url
    : null;
}

async function boundedBody(response, size) {
  if (!response.body) throw new Error("Provider returned an empty media body.");
  const reader = response.body.getReader();
  const output = new Uint8Array(size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > size)
        throw new Error("Media size changed while copying.");
      output.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) throw new Error("Media size changed while copying.");
    return output;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function reserveMedia(db, row, limit) {
  const result = await db
    .prepare(
      `INSERT INTO managed_media
    (object_key, owner_id, history_id, content_type, bytes, status, protected, created_at, expires_at)
    SELECT ?, ?, ?, ?, ?, 'reserved', ?, ?, ? WHERE
      ? <= MIN(?, COALESCE((SELECT json_extract(value, '$.limit') FROM studio_configuration WHERE key = 'storage'), ?))
      - (SELECT COALESCE(SUM(bytes),0) FROM managed_media WHERE status <> 'deleted')
    ON CONFLICT DO NOTHING`,
    )
    .bind(
      row.key,
      row.owner,
      row.id,
      row.type,
      row.bytes,
      row.keep ? 1 : 0,
      row.now,
      row.expires,
      row.bytes,
      limit,
      limit,
    )
    .run();
  return Boolean(result.meta.changes);
}

export async function copyManagedMedia(db, env, owner, id, keep = false) {
  const settings = await storageSettings(db);
  const r2 = r2Client(env);
  if (settings.mode === "Free" || !r2 || settings.endpoint !== r2.endpoint)
    throw new Error(
      "Managed storage is disabled. Download a local copy to keep this file.",
    );
  const existing = await db
    .prepare(
      "SELECT status FROM managed_media WHERE owner_id = ? AND history_id = ?",
    )
    .bind(owner, id)
    .first();
  if (existing?.status === "ready") {
    if (keep)
      await db
        .prepare(
          "UPDATE managed_media SET protected = 1, expires_at = NULL WHERE owner_id = ? AND history_id = ? AND status = 'ready'",
        )
        .bind(owner, id)
        .run();
    return;
  }
  if (existing && existing.status !== "deleted")
    throw new Error("A storage transfer is already recorded for this file.");
  const source = await db
    .prepare(
      "SELECT record FROM cloud_history WHERE owner_id = ? AND id = ? AND status = 'completed' AND deleted_at IS NULL",
    )
    .bind(owner, id)
    .first();
  const record = source ? JSON.parse(source.record) : null;
  const url = allowedSource(record?.urls?.[0], env);
  if (!url || (record.expiresAt && record.expiresAt <= Date.now()))
    throw new Error(
      "The original media is unavailable or its CDN is not configured.",
    );
  const head = await fetch(url, {
    method: "HEAD",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const bytes = Number(head.headers.get("content-length"));
  const type = head.headers.get("content-type")?.split(";")[0] ?? "";
  if (
    !head.ok ||
    !Number.isSafeInteger(bytes) ||
    bytes <= 0 ||
    bytes > MAX_FILE ||
    !PUBLIC_MEDIA.test(type)
  ) {
    throw new Error(
      "Media type or size could not be verified, or the file exceeds the 24 MiB transfer limit.",
    );
  }
  const key = `studio/${crypto.randomUUID()}`;
  const now = Date.now();
  const expires =
    keep || settings.mode === "Archive"
      ? null
      : now + settings.retentionDays * 86400000;
  if (existing?.status === "deleted")
    await db
      .prepare(
        "DELETE FROM managed_media WHERE owner_id = ? AND history_id = ? AND status = 'deleted'",
      )
      .bind(owner, id)
      .run();
  if (
    !(await reserveMedia(
      db,
      { key, owner, id, type, bytes, keep, now, expires },
      settings.limit,
    ))
  ) {
    throw new Error(
      "Managed storage is full or another copy is already in progress. You can download a local copy.",
    );
  }
  let attempted = false;
  try {
    await charge(db, "A");
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (
      !response.ok ||
      response.headers.get("content-type")?.split(";")[0] !== type
    )
      throw new Error("Provider media changed or is unavailable.");
    const body = await boundedBody(response, bytes);
    attempted = true;
    const result = await r2.fetch(key, {
      method: "PUT",
      body,
      headers: { "content-type": type, "x-amz-storage-class": "STANDARD" },
    });
    if (!result.ok) throw new Error("R2 rejected the media copy.");
    await db
      .prepare("UPDATE managed_media SET status = 'ready' WHERE object_key = ?")
      .bind(key)
      .run();
  } catch {
    if (attempted)
      await db
        .prepare(
          "UPDATE managed_media SET status = 'unconfirmed' WHERE object_key = ?",
        )
        .bind(key)
        .run();
    else
      await db
        .prepare(
          "DELETE FROM managed_media WHERE object_key = ? AND status = 'reserved'",
        )
        .bind(key)
        .run();
    throw new Error(
      "Media copy failed. Use the provider link or download a local copy.",
    );
  }
}

export async function cleanupMedia(db, env, dryRun = true) {
  const { results } = await db
    .prepare(
      `SELECT object_key, bytes FROM managed_media
    WHERE status = 'ready' AND protected = 0 AND expires_at <= ? ORDER BY expires_at LIMIT 20`,
    )
    .bind(Date.now())
    .all();
  const summary = {
    files: results.length,
    bytes: results.reduce((sum, row) => sum + row.bytes, 0),
    deleted: 0,
    recovered: 0,
    failed: 0,
  };
  if (dryRun || !results.length) return summary;
  const r2 = r2Client(env);
  if (!r2 || (await storageSettings(db)).endpoint !== r2.endpoint)
    throw new Error("R2 is unavailable.");
  for (const row of results) {
    const claim = await db
      .prepare(
        "UPDATE managed_media SET status = 'deleting' WHERE object_key = ? AND protected = 0 AND status = 'ready'",
      )
      .bind(row.object_key)
      .run();
    if (!claim.meta.changes) continue;
    try {
      const result = await r2.fetch(row.object_key, { method: "DELETE" });
      if (!result.ok && result.status !== 404) throw new Error("Delete failed");
      await db
        .prepare(
          "UPDATE managed_media SET status = 'deleted' WHERE object_key = ?",
        )
        .bind(row.object_key)
        .run();
      summary.deleted++;
      summary.recovered += row.bytes;
    } catch {
      summary.failed++;
      await db
        .prepare(
          "UPDATE managed_media SET status = 'ready' WHERE object_key = ? AND status = 'deleting'",
        )
        .bind(row.object_key)
        .run();
    }
  }
  return summary;
}

export async function downloadManagedMedia(db, env, owner, id) {
  const item = await db
    .prepare(
      "SELECT object_key FROM managed_media WHERE owner_id = ? AND history_id = ? AND status = 'ready'",
    )
    .bind(owner, id)
    .first();
  const r2 = r2Client(env);
  if (!item || !r2 || (await storageSettings(db)).endpoint !== r2.endpoint)
    return null;
  await charge(db, "B");
  return r2.download(item.object_key);
}

export async function removeManagedMedia(db, env, owner, id) {
  const r2 = r2Client(env);
  if (!r2 || (await storageSettings(db)).endpoint !== r2.endpoint)
    throw new Error("R2 is unavailable.");
  const row = await db
    .prepare(
      `UPDATE managed_media SET status = 'deleting'
    WHERE owner_id = ? AND history_id = ? AND status = 'ready' RETURNING object_key`,
    )
    .bind(owner, id)
    .first();
  if (!row) throw new Error("Managed file unavailable.");
  try {
    const response = await r2.fetch(row.object_key, { method: "DELETE" });
    if (!response.ok && response.status !== 404)
      throw new Error("Delete failed.");
    await db
      .prepare(
        "UPDATE managed_media SET status = 'deleted' WHERE object_key = ?",
      )
      .bind(row.object_key)
      .run();
  } catch {
    await db
      .prepare(
        "UPDATE managed_media SET status = 'ready' WHERE object_key = ? AND status = 'deleting'",
      )
      .bind(row.object_key)
      .run();
    throw new Error(
      "Could not confirm deletion. Managed capacity remains reserved.",
    );
  }
}

export async function reconcileMedia(db, env) {
  const r2 = r2Client(env);
  if (!r2 || (await storageSettings(db)).endpoint !== r2.endpoint)
    throw new Error("R2 is unavailable.");
  const cutoff = Date.now() - 10 * 60000;
  const { results } = await db
    .prepare(
      `SELECT object_key FROM managed_media WHERE
    status = 'unconfirmed' OR (status = 'reserved' AND created_at < ?) LIMIT 10`,
    )
    .bind(cutoff)
    .all();
  let resolved = 0;
  for (const row of results) {
    await charge(db, "B");
    const response = await r2.fetch(row.object_key, { method: "HEAD" });
    if (response.status === 404) {
      await db
        .prepare(
          "UPDATE managed_media SET status = 'deleted' WHERE object_key = ? AND status IN ('reserved','unconfirmed','deleting')",
        )
        .bind(row.object_key)
        .run();
      resolved++;
      continue;
    }
    const size = Number(response.headers.get("content-length"));
    if (response.ok && Number.isSafeInteger(size) && size > 0) {
      await db
        .prepare(
          "UPDATE managed_media SET status = 'ready', bytes = ? WHERE object_key = ? AND status IN ('reserved','unconfirmed')",
        )
        .bind(size, row.object_key)
        .run();
      resolved++;
    }
  }
  return { inspected: results.length, resolved };
}

export async function opportunisticCleanup(db, env) {
  const settings = await storageSettings(db);
  const local = new Date(Date.now() + 7 * 3600_000);
  if (
    settings.mode === "Free" ||
    !settings.autoCleanup ||
    local.getUTCHours() < 3
  )
    return;
  const day = local.toISOString().slice(0, 10);
  const claim = await db
    .prepare(
      `INSERT INTO studio_configuration (key, value) VALUES ('cleanup_day', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value < excluded.value`,
    )
    .bind(day)
    .run();
  if (!claim.meta.changes) return;
  const result = await cleanupMedia(db, env, false).catch(() => ({
    failed: 1,
  }));
  await db
    .prepare(
      "INSERT INTO studio_audit (id, actor, action, created_at) VALUES (?, 'system', ?, ?)",
    )
    .bind(
      crypto.randomUUID(),
      `Cleanup: ${result.deleted ?? 0} files deleted, ${result.recovered ?? 0} bytes recovered, ${result.failed} failures`,
      Date.now(),
    )
    .run();
}
