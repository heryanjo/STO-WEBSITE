import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { authorizeStudioUser } from "./access.mjs";
import { handleAdmin } from "./admin.mjs";
import { finalizeHistory, handleHistory, insertHistory, readHistory } from "./cloud-history.mjs";
import { handleStorageAdmin } from "./storage-admin.mjs";
import { cleanupMedia, copyManagedMedia, downloadManagedMedia, reserveMedia } from "./managed-storage.mjs";
import {
  acceptGeneration,
  beginGeneration,
  checkRequestOwner,
  monthRange,
  readStatistics,
  recordGenerationStatus,
  recordUploadRequest,
  rejectGeneration,
} from "./statistics.mjs";

const rootEmail = "owner@example.com";
const root = { id: "owner", email: rootEmail, role: "admin" };

function database() {
  const sqlite = new DatabaseSync(":memory:");
  for (const migration of [
    "0000_melodic_pretty_boy.sql",
    "0001_rich_longshot.sql",
    "0002_unique_the_fallen.sql",
    "0003_condemned_earthquake.sql",
    "0004_familiar_carlie_cooper.sql",
  ]) {
    sqlite.exec(
      readFileSync(new URL(`../drizzle/${migration}`, import.meta.url), "utf8"),
    );
  }
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        isSelect: /^\s*SELECT\b/i.test(sql),
        bind(...bindings) {
          values = bindings;
          return this;
        },
        async first() {
          return statement.get(...values) ?? null;
        },
        async all() {
          return { results: statement.all(...values) };
        },
        async run() {
          return {
            meta: { changes: Number(statement.run(...values).changes) },
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = await Promise.all(
          statements.map((statement) => statement.isSelect ? statement.all() : statement.run()),
        );
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, sqlite };
}

function historyRequest(method, body, search = "") {
  return new Request(`https://studio.example/api/history${search}`, {
    method, headers: { origin: "https://studio.example", "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function imageRow(id, status = "completed") {
  return { id, requestId: id.split("#")[0], surface: "image", modelId: "test", modelLabel: "Test Model", kind: "image",
    prompt: "Mock persisted prompt", ratio: "1 / 1", meta: "1K", createdAt: 1797055050000,
    status, urls: status === "completed" ? ["https://provider.example/image.png"] : [], settings: { resolution: "1k" } };
}

test("two clients share favorites and tombstones, while imports preserve owner boundaries and newer data", async () => {
  const { db, sqlite } = database();
  try {
    const row = imageRow("mock-run");
    const other = { id: "other", email: "other@example.com", role: "member" };
    const incoming = historyRequest("POST", { confirmed: true, records: [row, { ...row, id: "unsafe", urls: ["data:image/png;base64,a"] }] });
    assert.deepEqual((await (await handleHistory(incoming, db, root)).json()).results, ["imported", "invalid"]);
    assert.equal((await readHistory(db, other.id)).records.length, 0);
    assert.equal((await (await handleHistory(historyRequest("PATCH", { ids: [row.id], action: "favorite", value: true }), db, other)).json()).changed, 0);
    await handleHistory(historyRequest("PATCH", { ids: [row.id], action: "favorite", value: true }), db, root);
    assert.equal((await (await handleHistory(historyRequest("GET"), db, root)).json()).records[0].favorite, true);
    await handleHistory(historyRequest("POST", { confirmed: true, records: [{ ...row, prompt: "Old device copy" }] }), db, root);
    assert.equal((await readHistory(db, root.id)).records[0].prompt, row.prompt);
    await handleHistory(historyRequest("PATCH", { ids: [row.id], action: "delete" }), db, root);
    await handleHistory(historyRequest("POST", { confirmed: true, records: [row] }), db, root);
    assert.equal((await readHistory(db, root.id)).records.length, 0);
    assert.equal((await db.prepare("SELECT record FROM cloud_history").first()).record, null);
  } finally { sqlite.close(); }
});

test("provider reconciliation preserves multi-output records and cannot restore a deleted asset", async () => {
  const { db, sqlite } = database();
  try {
    await db.batch([0, 1].map(i => insertHistory(db, root.id, imageRow(`mock-job#${i}`, "running"))));
    const results = [0, 1].map(i => imageRow(`mock-job#${i}`));
    await finalizeHistory(db, root.id, "mock-job", results);
    assert.equal((await readHistory(db, root.id)).records.length, 2);
    await handleHistory(historyRequest("PATCH", { ids: [results[0].id], action: "delete" }), db, root);
    await finalizeHistory(db, root.id, "mock-job", results);
    assert.deepEqual((await readHistory(db, root.id)).records.map(row => row.id), [results[1].id]);
    const stats = await (await handleStorageAdmin(new Request("https://studio.example/api/admin/storage"), db, root)).json();
    assert.equal(stats.managedFiles, 0);
    assert.equal(stats.inventory.provider_links, 1);
    assert.equal(stats.databaseBytes, null);
    assert.equal((await handleStorageAdmin(new Request("https://studio.example/api/admin/storage"), db, { role: "member" })).status, 403);
  } finally { sqlite.close(); }
});

test("history cursors keep records with the same timestamp distinct", async () => {
  const { db, sqlite } = database();
  try {
    await db.batch(Array.from({ length: 42 }, (_, i) => insertHistory(db, root.id, imageRow(`row-${i}`))));
    const first = await readHistory(db, root.id);
    const second = await readHistory(db, root.id, first.cursor);
    assert.equal(second.cursor, null);
    assert.equal(new Set([...first.records, ...second.records].map(row => row.id)).size, 42);
  } finally { sqlite.close(); }
});

test("concurrent reservations cannot exceed the managed capacity and Free Mode makes no external request", async () => {
  const { db, sqlite } = database();
  try {
    const first = { key: "file-a", owner: root.id, id: "row-a", type: "image/png", bytes: 9, now: Date.now(), expires: null };
    const second = { ...first, key: "file-b", id: "row-b" };
    const results = await Promise.all([reserveMedia(db, first, 10), reserveMedia(db, second, 10)]);
    assert.equal(results.filter(Boolean).length, 1);
    await assert.rejects(copyManagedMedia(db, {}, root.id, "row-b"), /Managed storage is disabled/);
  } finally { sqlite.close(); }
});

test("cleanup dry run is bounded to expired, unprotected and fully uploaded files", async () => {
  const { db, sqlite } = database();
  try {
    const row = { key: "file-a", owner: root.id, id: "row-a", type: "image/png", bytes: 10, now: Date.now() - 500, expires: Date.now() - 100 };
    await reserveMedia(db, row, 100);
    await reserveMedia(db, { ...row, id: "row-b", key: "file-b", keep: true }, 100);
    await reserveMedia(db, { ...row, id: "row-c", key: "file-c" }, 100);
    await db.prepare("UPDATE managed_media SET status = 'ready' WHERE object_key IN ('file-a','file-b')").run();
    assert.deepEqual(await cleanupMedia(db, {}, true), { files: 1, bytes: 10, deleted: 0, recovered: 0, failed: 0 });
  } finally { sqlite.close(); }
});

test("R2 copy signs writes, removes eligible files, and preserves protected files and history", async () => {
  const { db, sqlite } = database();
  const originalFetch = globalThis.fetch;
  const env = { STUDIO_R2_ACCOUNT_ID: "a".repeat(32), STUDIO_R2_BUCKET: "preview-media",
    STUDIO_R2_ACCESS_KEY_ID: "mock-key", STUDIO_R2_SECRET_ACCESS_KEY: "mock-secret", STUDIO_MEDIA_CDN_HOSTS: "provider.example" };
  const endpoint = `https://${env.STUDIO_R2_ACCOUNT_ID}.r2.cloudflarestorage.com/preview-media`;
  const objects = new Set();
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    if (new URL(req.url).hostname === "provider.example") {
      assert.equal(req.redirect, "error");
      const headers = { "content-type": "image/png", "content-length": "3" };
      return new Response(req.method === "HEAD" ? null : new Uint8Array([1, 2, 3]), { headers });
    }
    assert.ok(req.url.startsWith(endpoint + "/studio/"));
    assert.match(req.headers.get("authorization"), /^AWS4-HMAC-SHA256 /);
    if (req.method === "PUT") {
      assert.equal(req.headers.get("x-amz-storage-class"), "STANDARD");
      assert.equal((await req.arrayBuffer()).byteLength, 3);
      objects.add(req.url);
    } else if (req.method === "DELETE") objects.delete(req.url);
    return new Response(null, { status: 200 });
  };
  try {
    await db.prepare("INSERT INTO studio_configuration (key,value) VALUES ('storage',?)")
      .bind(JSON.stringify({ mode: "Smart", limit: 100, retentionDays: 7, endpoint })).run();
    await db.batch(["kept", "temporary"].map(id => insertHistory(db, root.id, imageRow(id))));
    await copyManagedMedia(db, env, root.id, "kept", true);
    await copyManagedMedia(db, env, root.id, "temporary");
    await copyManagedMedia(db, env, root.id, "temporary");
    assert.equal(objects.size, 2);
    assert.equal(await downloadManagedMedia(db, env, "other", "kept"), null);
    assert.match(await downloadManagedMedia(db, env, root.id, "kept"), /X-Amz-Expires=120/);
    await db.prepare("UPDATE managed_media SET expires_at = 1").run();
    const result = await cleanupMedia(db, env, false);
    assert.equal(result.deleted, 1);
    assert.equal(result.recovered, 3);
    assert.equal(objects.size, 1);
    const history = await readHistory(db, root.id);
    assert.equal(history.records.length, 2);
    assert.equal(history.records.find(row => row.id === "kept").keepForever, true);
    assert.equal(history.records.find(row => row.id === "temporary").managedBytes, null);
  } finally { globalThis.fetch = originalFetch; sqlite.close(); }
});

function request(method, body, origin = "https://studio.example") {
  return new Request("https://studio.example/api/admin/users", {
    method,
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("verified identities must be on the allowlist and revocation applies immediately", async () => {
  const { db, sqlite } = database();
  try {
    assert.equal(
      await authorizeStudioUser(db, null, rootEmail, rootEmail),
      null,
    );
    assert.equal(
      await authorizeStudioUser(
        db,
        "outsider",
        "stranger@example.com",
        rootEmail,
      ),
      null,
    );
    assert.equal(
      (await authorizeStudioUser(db, "owner", " OWNER@example.com ", rootEmail))
        .role,
      "admin",
    );
    assert.equal(
      (
        await handleAdmin(
          request("POST", { email: "Member@Example.com" }),
          db,
          root,
          rootEmail,
        )
      ).status,
      200,
    );
    assert.equal(
      (await authorizeStudioUser(db, "member", "member@example.com", rootEmail))
        .role,
      "member",
    );
    await handleAdmin(
      request("PATCH", { email: "member@example.com", enabled: false }),
      db,
      root,
      rootEmail,
    );
    assert.equal(
      await authorizeStudioUser(db, "member", "member@example.com", rootEmail),
      null,
    );
    assert.equal(
      (
        await handleAdmin(
          request("PATCH", { email: rootEmail, enabled: false }),
          db,
          root,
          rootEmail,
        )
      ).status,
      409,
    );
    await handleAdmin(
      request("POST", { email: "member@example.com" }),
      db,
      root,
      rootEmail,
    );
    assert.equal(
      (await authorizeStudioUser(db, "member", "member@example.com", rootEmail))
        .role,
      "member",
    );
  } finally {
    sqlite.close();
  }
});

test("admin APIs reject members, cross-origin mutations and malformed emails", async () => {
  const { db, sqlite } = database();
  try {
    const member = {
      id: "member",
      email: "member@example.com",
      role: "member",
    };
    assert.equal(
      (
        await handleAdmin(
          request("POST", { email: "new@example.com" }),
          db,
          member,
          rootEmail,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await handleAdmin(
          new Request("https://studio.example/api/admin"),
          db,
          member,
          rootEmail,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await handleAdmin(
          request(
            "POST",
            { email: "new@example.com" },
            "https://attacker.example",
          ),
          db,
          root,
          rootEmail,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await handleAdmin(
          request("POST", { email: "invalid" }),
          db,
          root,
          rootEmail,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await handleAdmin(
          new Request("https://studio.example/api/admin?month=2026-13"),
          db,
          root,
          rootEmail,
        )
      ).status,
      400,
    );
    assert.equal(
      (await db.prepare("SELECT count(*) AS count FROM studio_users").first())
        .count,
      0,
    );
  } finally {
    sqlite.close();
  }
});

test("monthly counts use WIB boundaries, count output files, and remain idempotent", async () => {
  const { db, sqlite } = database();
  try {
    const { start, end } = monthRange("2026-12");
    assert.equal(start, Date.parse("2026-11-30T17:00:00Z"));
    assert.equal(end, Date.parse("2026-12-31T17:00:00Z"));
    assert.equal(monthRange("2028-02").days, 29);
    assert.throws(() => monthRange("2026-00"));
    const imageId = await beginGeneration(
      db,
      root,
      { id: "test-image", surface: "image" },
      start,
    );
    await acceptGeneration(db, imageId, "request-image");
    const completed = {
      status: "completed",
      images: [
        { url: "https://cdn/1" },
        { url: "https://cdn/2" },
        { url: "https://cdn/2" },
      ],
    };
    await Promise.all([
      recordGenerationStatus(db, root.id, "request-image", completed),
      recordGenerationStatus(db, root.id, "request-image", completed),
    ]);
    await recordGenerationStatus(db, root.id, "request-image", {
      status: "running",
    });
    const videoId = await beginGeneration(
      db,
      root,
      { id: "test-video", surface: "video" },
      end - 1,
    );
    await acceptGeneration(db, videoId, "request-video");
    await recordGenerationStatus(db, root.id, "request-video", {
      status: "completed",
      video: { url: "https://cdn/video" },
    });
    const nextMonth = await beginGeneration(
      db,
      root,
      { id: "test-image", surface: "image" },
      end,
    );
    await acceptGeneration(db, nextMonth, "next-month");
    await recordGenerationStatus(db, root.id, "next-month", completed);
    const failed = await beginGeneration(
      db,
      root,
      { id: "test-image", surface: "image" },
      start + 100,
    );
    await rejectGeneration(db, failed, true);
    const ambiguous = await beginGeneration(
      db,
      root,
      { id: "test-image", surface: "image" },
      start + 200,
    );
    await rejectGeneration(db, ambiguous, false);
    await recordUploadRequest(db, root.id, "image/png");
    const stats = await readStatistics(db, "2026-12");
    assert.equal(stats.monthly.images, 2);
    assert.equal(stats.monthly.videos, 1);
    assert.equal(stats.monthly.requests, 4);
    assert.equal(stats.monthly.completed, 2);
    assert.equal(stats.monthly.failed, 1);
    assert.equal(stats.monthly.pending, 1);
    assert.equal(stats.totals.images, 4);
    assert.equal(stats.daily.length, 31);
    assert.equal(stats.daily[0].images, 2);
    assert.equal(stats.daily[30].videos, 1);
    assert.equal(
      await checkRequestOwner(db, "someone-else", "request-image"),
      false,
    );
    assert.equal(await checkRequestOwner(db, root.id, "request-image"), true);
    assert.equal(
      await checkRequestOwner(db, root.id, "pre-deployment-request"),
      true,
    );
    await recordGenerationStatus(db, "someone-else", "request-video", {
      status: "failed",
    });
    assert.equal((await readStatistics(db, "2026-12")).monthly.completed, 2);
  } finally {
    sqlite.close();
  }
});

test("an interrupted acceptance write can be retried without duplicating the request", async () => {
  const { db, sqlite } = database();
  try {
    const id = await beginGeneration(db, root, {
      id: "test",
      surface: "image",
    });
    const original = db.prepare.bind(db);
    let interrupted = true;
    const flaky = {
      prepare(sql) {
        const statement = original(sql);
        if (sql.includes("SET request_id")) {
          const run = statement.run.bind(statement);
          statement.run = async () => {
            const result = await run();
            if (interrupted) {
              interrupted = false;
              throw new Error("Interrupted response");
            }
            return result;
          };
        }
        return statement;
      },
    };
    await acceptGeneration(flaky, id, "accepted-request");
    assert.equal(
      (
        await db
          .prepare("SELECT count(*) AS count FROM studio_generations")
          .first()
      ).count,
      1,
    );
    assert.equal(
      (await db.prepare("SELECT request_id FROM studio_generations").first())
        .request_id,
      "accepted-request",
    );
  } finally {
    sqlite.close();
  }
});
