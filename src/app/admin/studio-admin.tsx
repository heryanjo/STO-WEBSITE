"use client";

import { useEffect, useState, type FormEvent } from "react";

type Counts = {
  requests: number;
  images: number;
  videos: number;
  completed: number;
  failed: number;
  pending: number;
};
type Member = {
  email: string;
  enabled: number;
  created_at: number;
  last_seen_at: number | null;
  templates: number;
};
type AdminData = {
  month: string;
  adminEmail: string;
  totals: Counts & { first_recorded_at: number | null };
  monthly: Counts;
  daily: (Counts & { day: string })[];
  models: (Counts & { model_id: string; kind: string })[];
  users: (Counts & { email: string })[];
  recent: {
    id: string;
    request_id: string | null;
    email: string;
    model_id: string;
    kind: string;
    status: string;
    image_count: number;
    video_count: number;
    created_at: number;
  }[];
  inventory: {
    templates: number;
    active_users: number;
    registered_users: number;
    upload_requests: number;
  };
  members: Member[];
};

const number = (value: number) => value.toLocaleString("en-GB");
const date = (value: number | null) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        timeZone: "Asia/Jakarta",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "None yet";
const statusLabel: Record<string, string> = {
  submitting: "Submitted",
  queued: "Queued",
  running: "In progress",
  in_progress: "In progress",
  completed: "Completed",
  failed: "Failed",
  nsfw: "Blocked",
  canceled: "Canceled",
  unconfirmed: "Unconfirmed",
};

async function readResponse(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(body?.error ?? `Request failed (${response.status}).`);
  return body;
}

export function AdminDashboard({ className }: { className: string }) {
  const [month, setMonth] = useState(() =>
    new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7),
  );
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [memberError, setMemberError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/admin?month=${encodeURIComponent(month)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(readResponse)
      .then((body) => {
        if (!controller.signal.aborted) setData(body);
      })
      .catch((caught) => {
        if (!controller.signal.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : "Statistics could not be loaded.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [month, revision]);

  async function changeMember(
    method: "POST" | "PATCH",
    memberEmail: string,
    enabled?: boolean,
  ) {
    setSaving(true);
    setNotice("");
    setMemberError("");
    try {
      await readResponse(
        await fetch("/api/admin/users", {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: memberEmail,
            ...(enabled === undefined ? {} : { enabled }),
          }),
        }),
      );
      setEmail("");
      setNotice(
        method === "POST"
          ? "Email added. If the Site is private, grant access in ChatGPT Sites too."
          : "Access updated.",
      );
      setRevision((value) => value + 1);
    } catch (caught) {
      setMemberError(
        caught instanceof Error
          ? caught.message
          : "Changes could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void changeMember("POST", email.trim());
  }

  const maximum = Math.max(
    1,
    ...(data?.daily.map((day) => day.images + day.videos) ?? []),
  );

  return (
    <div className={`studio-admin ${className}`}>
      <a className="admin-skip" href="#admin-content">
        Skip to statistics
      </a>
      <header className="admin-header">
        <a className="admin-brand" href="/">
          <img src="/brand/bo-mark-sm.png" width="40" height="40" alt="" />
          <span>
            Black Owl <small>AI Studio</small>
          </span>
        </a>
        <nav aria-label="Admin">
          <a href="/admin/storage">Storage and usage</a>
          <a href="/">Open studio</a>
          <a href="#members">User access</a>
          <a target="_top" href="/signout-with-chatgpt?return_to=%2F">
            Sign out
          </a>
        </nav>
      </header>
      <main id="admin-content">
        <div className="admin-heading">
          <div>
            <h1>Studio statistics</h1>
            <p>Generation activity and account access.</p>
          </div>
          <div className="admin-period">
            <label htmlFor="admin-month">Report month</label>
            <div>
              <input
                id="admin-month"
                type="month"
                min="2000-01"
                max="2100-12"
                value={month}
                onInput={(event) => {
                  if (event.currentTarget.value) setMonth(event.currentTarget.value);
                }}
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => setRevision((value) => value + 1)}
              >
                Refresh
              </button>
            </div>
          </div>
        </div>
        <div aria-live="polite" className="admin-feedback">
          {loading && <p role="status">Loading statistics…</p>}
          {error && (
            <p className="admin-error" role="alert">
              {error}{" "}
              <button
                type="button"
                onClick={() => setRevision((value) => value + 1)}
              >
                Try again
              </button>
            </p>
          )}
        </div>
        {data && !loading && !error && (
          <>
            <section className="admin-monthly" aria-label="Results for the selected month">
              <div className="admin-primary-stat">
                <span>Images this month</span>
                <strong>{number(data.monthly.images)}</strong>
              </div>
              <div className="admin-primary-stat">
                <span>Videos this month</span>
                <strong>{number(data.monthly.videos)}</strong>
              </div>
              <dl className="admin-counts">
                <div>
                  <dt>Generation requests</dt>
                  <dd>{number(data.monthly.requests)}</dd>
                </div>
                <div>
                  <dt>Completed</dt>
                  <dd>{number(data.monthly.completed)}</dd>
                </div>
                <div>
                  <dt>Failed, blocked or canceled</dt>
                  <dd>{number(data.monthly.failed)}</dd>
                </div>
                <div>
                  <dt>Pending or unconfirmed</dt>
                  <dd>{number(data.monthly.pending)}</dd>
                </div>
              </dl>
            </section>
            <p className="admin-note">
              Dates use request time in Jakarta (WIB). Counts reflect results confirmed by Higgsfield. Imported browser records are listed in Media records.
            </p>
            <section className="admin-section" aria-labelledby="daily-heading">
              <div className="admin-section-heading">
                <h2 id="daily-heading">Daily results</h2>
                <p className="admin-legend">
                  <span>Images</span>
                  <span>Video</span>
                </p>
              </div>
              {!data.monthly.images && !data.monthly.videos && (
                <p className="admin-empty">
                  No confirmed results this month.
                </p>
              )}
              <div
                className="admin-chart"
                role="img"
                aria-label={`Daily chart for ${data.month}. Total ${data.monthly.images} images and ${data.monthly.videos} videos. See the daily table for details.`}
              >
                {data.daily.map((day) => (
                  <div
                    className="admin-chart-day"
                    key={day.day}
                    title={`${day.day} · ${day.images} images · ${day.videos} video`}
                  >
                    <div className="admin-chart-track">
                      <span
                        className="admin-bar-video"
                        style={{ height: `${(day.videos / maximum) * 100}%` }}
                      />
                      <span
                        className="admin-bar-image"
                        style={{ height: `${(day.images / maximum) * 100}%` }}
                      />
                    </div>
                    <span>{Number(day.day.slice(-2))}</span>
                  </div>
                ))}
              </div>
              <details>
                <summary>Show daily table</summary>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Daily generation results and status
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Images</th>
                        <th scope="col">Video</th>
                        <th scope="col">Completed</th>
                        <th scope="col">Failed, blocked or canceled</th>
                        <th scope="col">Pending</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.daily.map((day) => (
                        <tr key={day.day}>
                          <th scope="row">{day.day}</th>
                          <td>{day.requests}</td>
                          <td>{day.images}</td>
                          <td>{day.videos}</td>
                          <td>{day.completed}</td>
                          <td>{day.failed}</td>
                          <td>{day.pending}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
            <section className="admin-section" aria-labelledby="totals-heading">
              <h2 id="totals-heading">Stored data</h2>
              <dl className="admin-inventory">
                <div>
                  <dt>Total images</dt>
                  <dd>{number(data.totals.images)}</dd>
                </div>
                <div>
                  <dt>Total videos</dt>
                  <dd>{number(data.totals.videos)}</dd>
                </div>
                <div>
                  <dt>Prompt templates</dt>
                  <dd>{number(data.inventory.templates)}</dd>
                </div>
                <div>
                  <dt>Active emails</dt>
                  <dd>{number(data.inventory.active_users)}</dd>
                </div>
                <div>
                  <dt>Upload URL requests this month</dt>
                  <dd>{number(data.inventory.upload_requests)}</dd>
                </div>
              </dl>
              <p className="admin-note">
                {data.totals.first_recorded_at
                  ? `First recorded request ${date(data.totals.first_recorded_at)} WIB.`
                  : "No generation requests recorded yet."}{" "}
                Totals start when server tracking was enabled.
              </p>
            </section>
            <div className="admin-two-columns">
              <section className="admin-section">
                <h2>Model usage this month</h2>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Generations by model
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Images</th>
                        <th scope="col">Video</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.models.map((model) => (
                        <tr key={`${model.model_id}-${model.kind}`}>
                          <th scope="row">{model.model_id}</th>
                          <td>{model.requests}</td>
                          <td>{model.images}</td>
                          <td>{model.videos}</td>
                        </tr>
                      ))}
                      {!data.models.length && (
                        <tr>
                          <td colSpan={4}>No model usage yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className="admin-section">
                <h2>Account usage this month</h2>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Generations by email
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Email</th>
                        <th scope="col">Requests</th>
                        <th scope="col">Images</th>
                        <th scope="col">Video</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.users.map((user) => (
                        <tr key={user.email}>
                          <th scope="row">{user.email}</th>
                          <td>{user.requests}</td>
                          <td>{user.images}</td>
                          <td>{user.videos}</td>
                        </tr>
                      ))}
                      {!data.users.length && (
                        <tr>
                          <td colSpan={4}>No account activity yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <section
              id="members"
              className="admin-section"
              aria-labelledby="members-heading"
            >
              <h2 id="members-heading">Allowed emails</h2>
              <p>
                Users sign in to ChatGPT with a Google account that uses an allowed email. Primary administrator: {data.adminEmail}.
              </p>
              <p className="admin-note">
                On a private Site, add each email to the ChatGPT Sites sharing settings as well.
              </p>
              <form className="admin-member-form" onSubmit={addMember}>
                <div>
                  <label htmlFor="member-email">User email</label>
                  <input
                    id="member-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                  />
                </div>
                <button type="submit" disabled={saving || !email.trim()}>
                  {saving ? "Saving…" : "Add email"}
                </button>
              </form>
              {notice && (
                <p className="admin-success" role="status">
                  {notice}
                </p>
              )}
              {memberError && (
                <p className="admin-error" role="alert">
                  {memberError}
                </p>
              )}
              <div className="admin-table-wrap">
                <table>
                  <caption className="admin-sr">
                    Registered users and access
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Email</th>
                      <th scope="col">Access</th>
                      <th scope="col">Template</th>
                      <th scope="col">Last seen (WIB)</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.members.map((member) => (
                      <tr key={member.email}>
                        <th scope="row">
                          {member.email}
                          {member.email === data.adminEmail && (
                            <small className="admin-role">Primary admin</small>
                          )}
                        </th>
                        <td>
                          {member.enabled ? "Allowed" : "Disabled"}
                        </td>
                        <td>{member.templates}</td>
                        <td>{date(member.last_seen_at)}</td>
                        <td>
                          {member.email !== data.adminEmail ? (
                            <button
                              type="button"
                              className="admin-quiet"
                              disabled={saving}
                              aria-label={`${member.enabled ? "Revoke access" : "Enable access"} ${member.email}`}
                              onClick={() =>
                                void changeMember(
                                  "PATCH",
                                  member.email,
                                  !member.enabled,
                                )
                              }
                            >
                              {member.enabled ? "Revoke access" : "Enable"}
                            </button>
                          ) : (
                            "Admin"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="admin-section">
              <h2>Recent requests this month</h2>
              <p className="admin-note">
                Shows up to 100 recent requests.
              </p>
              <div className="admin-table-wrap">
                <table>
                  <caption className="admin-sr">
                    Recent generation history
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Time (WIB)</th>
                      <th scope="col">Email</th>
                      <th scope="col">Model</th>
                      <th scope="col">Status</th>
                      <th scope="col">Images</th>
                      <th scope="col">Video</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((run) => (
                      <tr key={run.id}>
                        <td>{date(run.created_at)}</td>
                        <td>{run.email}</td>
                        <td>{run.model_id}</td>
                        <td>{statusLabel[run.status] ?? run.status}</td>
                        <td>{run.image_count}</td>
                        <td>{run.video_count}</td>
                      </tr>
                    ))}
                    {!data.recent.length && (
                      <tr>
                        <td colSpan={6}>
                          No requests this month.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
