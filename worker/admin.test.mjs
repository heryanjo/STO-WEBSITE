import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { authorizeStudioUser } from "./access.mjs";
import { handleAdmin } from "./admin.mjs";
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
          statements.map((statement) => statement.all()),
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
