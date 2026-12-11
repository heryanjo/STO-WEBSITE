const headers = { "cache-control": "private, no-store" };

function json(data, status = 200) {
  return Response.json(data, { status, headers });
}

export async function handleTemplates(request, db, ownerId) {
  if (!ownerId) return json({error: "Sign in to access templates."}, 401);
  const { origin, pathname } = new URL(request.url);
  const match = /^\/api\/templates(?:\/([0-9a-f-]{36}))?$/.exec(pathname);
  if (!match) return json({error: "Template not found."}, 404);
  const id = match[1];
  if (request.method === "GET" && !id) {
    const { results } = await db.prepare(
      "SELECT id, title, prompt, revision FROM prompt_templates WHERE owner_id = ? ORDER BY updated_at DESC, id"
    ).bind(ownerId).all();
    return json({templates: results});
  }
  const allowed = id ? ["PUT", "DELETE"] : ["POST"];
  if (!allowed.includes(request.method)) return json({error: "Unsupported operation."}, 405);
  if (request.headers.get("origin") !== origin) return json({error: "Invalid request origin."}, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({error: "Expected JSON."}, 415);
  }
  const body = await request.json().catch(() => null);
  if (!body || (id && !Number.isSafeInteger(body.revision))) return json({error: "Invalid template."}, 400);
  if (request.method === "DELETE") {
    const result = await db.prepare(
      "DELETE FROM prompt_templates WHERE id = ? AND owner_id = ? AND revision = ?"
    ).bind(id, ownerId, body.revision).run();
    return result.meta.changes ? json({deleted: true}) : stale();
  }
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!title || title.length > 120 || !prompt || prompt.length > 16000) {
    return json({error: "Enter a name (up to 120 characters) and a prompt (up to 16,000 characters)."}, 400);
  }
  if (!id) {
    const newId = crypto.randomUUID();
    await db.prepare("INSERT INTO prompt_templates (id, owner_id, title, prompt, updated_at) VALUES (?, ?, ?, ?, ?)")
      .bind(newId, ownerId, title, prompt, Date.now()).run();
    return json({template: {id: newId, title, prompt, revision: 1}}, 201);
  }
  const result = await db.prepare(
    "UPDATE prompt_templates SET title = ?, prompt = ?, updated_at = ?, revision = revision + 1 WHERE id = ? AND owner_id = ? AND revision = ?"
  ).bind(title, prompt, Date.now(), id, ownerId, body.revision).run();
  return result.meta.changes ? json({template: {id, title, prompt, revision: body.revision + 1}}) : stale();
}

function stale() {
  return json({error: "This template changed or was removed. Reopen Templates to refresh your list."}, 409);
}
