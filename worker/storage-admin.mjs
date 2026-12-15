import { providerUrl } from "./cloud-history.mjs";
import {
  cleanupMedia,
  downloadManagedMedia,
  MAX_CAPACITY,
  r2Client,
  reconcileMedia,
  removeManagedMedia,
  storageSettings,
} from "./managed-storage.mjs";

export const defaultPricing = {
  allocation: 125,
  siteWithDatabase: 25,
  databasePerGiB: 150,
  filesPerGiB: 3.75,
  trafficPer100k: 15,
  customDomain: 25,
  estimatedRequests: 0,
};

export function auditStatement(db, user, action) {
  return db
    .prepare(
      "INSERT INTO studio_audit (id, actor, action, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(crypto.randomUUID(), user.email, action, Date.now());
}

const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store" },
  });

export async function handleStorageAdmin(request, db, user, env = {}) {
  if (user?.role !== "admin")
    return json({ error: "Administrator access required." }, 403);
  const url = new URL(request.url);
  if (request.method === "POST") {
    if (request.headers.get("origin") !== url.origin)
      return json({ error: "Invalid origin." }, 403);
    const raw = await request.json().catch(() => null);
    try {
      if (url.pathname === "/api/admin/storage/test") {
        const r2 = r2Client(env);
        const response = r2 && (await r2.fetch(null, { method: "HEAD" }));
        return response?.ok
          ? json({ connected: true })
          : json({ error: "R2 connection failed." }, 422);
      }
      if (url.pathname === "/api/admin/storage/cleanup") {
        const result = await cleanupMedia(db, env, raw?.confirm !== true);
        if (raw?.confirm === true)
          await auditStatement(
            db,
            user,
            `Cleanup: ${result.deleted} files, ${result.recovered} bytes, ${result.failed} failures`,
          ).run();
        return json(result);
      }
      if (url.pathname === "/api/admin/storage/reconcile") {
        const result = await reconcileMedia(db, env);
        await auditStatement(
          db,
          user,
          `Reconciled ${result.resolved} of ${result.inspected} transfers`,
        ).run();
        return json(result);
      }
      if (url.pathname === "/api/admin/storage/delete") {
        if (
          raw?.confirm !== true ||
          !Array.isArray(raw.keys) ||
          !raw.keys.length ||
          raw.keys.length > 20 ||
          !raw.keys.every(
            (key) =>
              typeof key === "string" && /^studio\/[a-f0-9-]{36}$/.test(key),
          )
        )
          return json({ error: "Confirm up to 20 managed files." }, 400);
        let deleted = 0;
        let failed = 0;
        let bytes = 0;
        for (const key of new Set(raw.keys)) {
          const row = await db
            .prepare(
              "SELECT owner_id, history_id, bytes, protected FROM managed_media WHERE object_key = ? AND status = 'ready'",
            )
            .bind(key)
            .first();
          if (!row || (row.protected && raw.confirmProtected !== true)) {
            failed++;
            continue;
          }
          try {
            await removeManagedMedia(db, env, row.owner_id, row.history_id);
            deleted++;
            bytes += row.bytes;
          } catch {
            failed++;
          }
        }
        await auditStatement(
          db,
          user,
          `Deleted ${deleted} managed files (${bytes} bytes), ${failed} skipped or failed`,
        ).run();
        return json({ deleted, failed, bytes });
      }
      if (url.pathname === "/api/admin/storage/mode") {
        if (
          !["Free", "Smart", "Archive"].includes(raw?.mode) ||
          !Number.isInteger(raw.limit) ||
          raw.limit < 0 ||
          raw.limit > MAX_CAPACITY ||
          !Number.isInteger(raw.retentionDays) ||
          raw.retentionDays < 1 ||
          raw.retentionDays > 90 ||
          typeof raw.autoCleanup !== "boolean"
        ) {
          return json(
            {
              error:
                "Use a storage limit up to 8 GB and retention between 1 and 90 days.",
            },
            400,
          );
        }
        const previous = await storageSettings(db);
        const r2 = r2Client(env);
        if (raw.mode !== "Free") {
          if (raw.confirm !== true || !r2 || !env.STUDIO_MEDIA_CDN_HOSTS)
            return json(
              {
                error:
                  "Configure the R2 secrets and trusted media CDN hosts, then confirm storage use.",
              },
              409,
            );
          if (previous.endpoint && previous.endpoint !== r2.endpoint)
            return json(
              {
                error:
                  "The configured bucket differs from the recorded bucket.",
              },
              409,
            );
          const checked = await r2.fetch(null, { method: "HEAD" });
          if (!checked.ok) return json({ error: "R2 connection failed." }, 422);
        }
        const value = {
          mode: raw.mode,
          limit: raw.limit,
          retentionDays: raw.retentionDays,
          autoCleanup: raw.autoCleanup,
          endpoint: raw.mode === "Free" ? previous.endpoint : r2.endpoint,
        };
        await db.batch([
          db
            .prepare(
              `INSERT INTO studio_configuration (key, value) VALUES ('storage', ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            )
            .bind(JSON.stringify(value)),
          auditStatement(db, user, `Set storage mode to ${raw.mode}`),
        ]);
        return json({ saved: true });
      }
    } catch {
      return json({ error: "Storage operation could not be completed." }, 502);
    }
    return json({ error: "Not found." }, 404);
  }
  if (request.method === "PUT") {
    if (
      url.pathname !== "/api/admin/storage" ||
      request.headers.get("origin") !== url.origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return json({ error: "Invalid request." }, 403);
    const raw = await request.json().catch(() => null);
    const keys = Object.keys(defaultPricing);
    if (
      !raw ||
      !keys.every(
        (key) =>
          typeof raw[key] === "number" &&
          Number.isFinite(raw[key]) &&
          raw[key] >= 0 &&
          raw[key] <= 1e9,
      )
    ) {
      return json({ error: "Enter valid nonnegative pricing estimates." }, 400);
    }
    const pricing = Object.fromEntries(keys.map((key) => [key, raw[key]]));
    await db.batch([
      db
        .prepare(
          `INSERT INTO studio_configuration (key, value) VALUES ('pricing', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        )
        .bind(JSON.stringify(pricing)),
      auditStatement(db, user, "Updated pricing assumptions"),
    ]);
    return json({ pricing });
  }
  if (request.method !== "GET")
    return json({ error: "Unsupported method." }, 405);
  if (url.pathname === "/api/admin/storage/file") {
    const key = url.searchParams.get("key");
    const row =
      key &&
      (await db
        .prepare(
          "SELECT owner_id, history_id FROM managed_media WHERE object_key = ? AND status = 'ready'",
        )
        .bind(key)
        .first());
    if (!row) return json({ error: "Managed media unavailable." }, 404);
    try {
      const link = await downloadManagedMedia(
        db,
        env,
        row.owner_id,
        row.history_id,
      );
      return link
        ? new Response(null, {
            status: 303,
            headers: {
              location: link,
              "cache-control": "private, no-store",
              "referrer-policy": "no-referrer",
            },
          })
        : json({ error: "Managed media unavailable." }, 404);
    } catch {
      return json(
        { error: "The storage operation budget is unavailable or exhausted." },
        409,
      );
    }
  }

  if (url.pathname === "/api/admin/storage/media") {
    const page = Number(url.searchParams.get("page") ?? 0);
    const kind = url.searchParams.get("kind") ?? "";
    const state = url.searchParams.get("state") ?? "";
    const search = (url.searchParams.get("search") ?? "").trim().slice(0, 100);
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      page > 10000 ||
      !["", "image", "video"].includes(kind) ||
      !["", "archived", "expired", "failed"].includes(state)
    )
      return json({ error: "Invalid filters." }, 400);
    const conditions = ["h.deleted_at IS NULL"];
    const values = [];
    if (kind) {
      conditions.push("json_extract(h.record, '$.kind') = ?");
      values.push(kind);
    }
    if (state === "archived") conditions.push("h.archived = 1");
    if (state === "failed") conditions.push("h.status = 'failed'");
    if (state === "expired") {
      conditions.push("json_extract(h.record, '$.expiresAt') <= ?");
      values.push(Date.now());
    }
    if (search) {
      conditions.push(
        "(instr(lower(coalesce(u.email, '')), lower(?)) > 0 OR instr(lower(json_extract(h.record, '$.modelLabel')), lower(?)) > 0)",
      );
      values.push(search, search);
    }
    const backend = url.searchParams.get("backend") ?? "";
    if (backend === "r2") conditions.push("m.object_key IS NOT NULL");
    if (backend === "provider") conditions.push("m.object_key IS NULL");
    const from = Date.parse(
      `${url.searchParams.get("from") ?? ""}T00:00:00+07:00`,
    );
    const through = Date.parse(
      `${url.searchParams.get("through") ?? ""}T00:00:00+07:00`,
    );
    if (Number.isFinite(from)) {
      conditions.push("h.created_at >= ?");
      values.push(from);
    }
    if (Number.isFinite(through)) {
      conditions.push("h.created_at < ?");
      values.push(through + 86400000);
    }
    const { results } = await db
      .prepare(
        `SELECT h.id, h.status, h.record, h.favorite, h.archived, h.created_at, u.email,
      m.object_key, m.bytes, m.protected
      FROM cloud_history h LEFT JOIN studio_users u ON u.email = (SELECT email FROM studio_users WHERE user_id = h.owner_id ORDER BY email LIMIT 1)
      LEFT JOIN managed_media m ON m.owner_id = h.owner_id AND m.history_id = h.id AND m.status = 'ready'
      WHERE ${conditions.join(" AND ")} ORDER BY h.created_at DESC, h.owner_id, h.id LIMIT 41 OFFSET ?`,
      )
      .bind(...values, page * 40)
      .all();
    const rows = results.slice(0, 40).map((row) => {
      const record = JSON.parse(row.record);
      return {
        id: row.id,
        email: row.email,
        status: row.status,
        kind: record.kind,
        model: record.modelLabel,
        createdAt: row.created_at,
        expiresAt: record.expiresAt ?? null,
        favorite: !!row.favorite,
        archived: !!row.archived,
        managedKey: row.object_key,
        bytes: row.bytes,
        keepForever: !!row.protected,
        urls: (record.urls ?? []).filter(providerUrl),
      };
    });
    return json({ rows, hasMore: results.length > 40 });
  }
  if (url.pathname !== "/api/admin/storage")
    return json({ error: "Not found." }, 404);
  const { results } = await db
    .prepare(
      `SELECT COUNT(*) AS records,
    COALESCE(SUM(json_array_length(record, '$.urls')), 0) AS provider_links,
    COALESCE(SUM(archived), 0) AS archived,
    COALESCE(SUM(json_extract(record, '$.expiresAt') <= ?), 0) AS expired,
    COALESCE(SUM(length(CAST(record AS BLOB))), 0) AS payload_bytes FROM cloud_history WHERE deleted_at IS NULL`,
    )
    .bind(Date.now())
    .all();
  const config = await db
    .prepare("SELECT value FROM studio_configuration WHERE key = 'pricing'")
    .first();
  const { results: activity } = await db
    .prepare(
      "SELECT id, actor, action, created_at FROM studio_audit ORDER BY created_at DESC LIMIT 50",
    )
    .all();
  const pricing = config ? JSON.parse(config.value) : defaultPricing;
  const settings = await storageSettings(db);
  const stored = await db
    .prepare(
      `SELECT COALESCE(SUM(bytes),0) AS bytes, COALESCE(SUM(status='ready'),0) AS files,
    COALESCE(SUM(CASE WHEN protected = 1 AND status = 'ready' THEN bytes ELSE 0 END),0) AS protected_bytes,
    COALESCE(SUM(CASE WHEN status = 'ready' AND content_type LIKE 'image/%' THEN bytes ELSE 0 END),0) AS image_bytes,
    COALESCE(SUM(CASE WHEN status = 'ready' AND content_type LIKE 'video/%' THEN bytes ELSE 0 END),0) AS video_bytes,
    COALESCE(SUM(CASE WHEN status = 'ready' AND protected = 0 AND expires_at <= ? THEN bytes ELSE 0 END),0) AS cleanup_bytes,
    COALESCE(SUM(status IN ('reserved','unconfirmed','deleting')),0) AS transfers
    FROM managed_media WHERE status <> 'deleted'`,
    )
    .bind(Date.now())
    .first();
  const r2 = r2Client(env);
  return json({
    mode: settings.mode,
    managedBytes: stored.bytes,
    managedFiles: stored.files,
    managedCapacity: settings.limit,
    storage: {
      mode: settings.mode,
      limit: settings.limit,
      retentionDays: settings.retentionDays,
      autoCleanup: settings.autoCleanup,
    },
    managedTotals: stored,
    externalR2: r2 ? "Credentials configured" : "Not configured",
    r2Endpoint: r2?.endpoint ?? null,
    recommendedR2LimitBytes: MAX_CAPACITY,
    cleanup:
      settings.autoCleanup && settings.mode !== "Free"
        ? "On authenticated activity after 03:00 WIB"
        : "Automatic cleanup disabled",
    databaseBytes: null,
    inventory: results[0],
    pricing,
    pricingDate: "2026-12-15",
    activity,
  });
}
