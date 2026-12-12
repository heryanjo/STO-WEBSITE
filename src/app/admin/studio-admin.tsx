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

const number = (value: number) => value.toLocaleString("id-ID");
const date = (value: number | null) =>
  value
    ? new Date(value).toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Belum ada";
const statusLabel: Record<string, string> = {
  submitting: "Dikirim",
  queued: "Antrean",
  running: "Diproses",
  in_progress: "Diproses",
  completed: "Selesai",
  failed: "Gagal",
  nsfw: "Diblokir",
  canceled: "Dibatalkan",
  unconfirmed: "Belum terkonfirmasi",
};

async function readResponse(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(body?.error ?? `Permintaan gagal (${response.status}).`);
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
              : "Data belum dapat dimuat.",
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
          ? "Email berhasil didaftarkan. Pastikan email ini juga mendapat izin berbagi di ChatGPT Sites."
          : "Status akses berhasil diperbarui.",
      );
      setRevision((value) => value + 1);
    } catch (caught) {
      setMemberError(
        caught instanceof Error
          ? caught.message
          : "Perubahan belum dapat disimpan.",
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
        Langsung ke statistik
      </a>
      <header className="admin-header">
        <a className="admin-brand" href="/">
          <img src="/brand/bo-mark-sm.png" width="40" height="40" alt="" />
          <span>
            Black Owl <small>AI Studio</small>
          </span>
        </a>
        <nav aria-label="Admin">
          <a href="/">Buka studio</a>
          <a href="#members">Akses pengguna</a>
          <a target="_top" href="/signout-with-chatgpt?return_to=%2F">
            Keluar
          </a>
        </nav>
      </header>
      <main id="admin-content">
        <div className="admin-heading">
          <div>
            <h1>Statistik studio</h1>
            <p>Aktivitas generasi dan akses akun Black Owl.</p>
          </div>
          <div className="admin-period">
            <label htmlFor="admin-month">Bulan laporan</label>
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
                Perbarui
              </button>
            </div>
          </div>
        </div>
        <div aria-live="polite" className="admin-feedback">
          {loading && <p role="status">Memuat statistik…</p>}
          {error && (
            <p className="admin-error" role="alert">
              {error}{" "}
              <button
                type="button"
                onClick={() => setRevision((value) => value + 1)}
              >
                Coba lagi
              </button>
            </p>
          )}
        </div>
        {data && !loading && !error && (
          <>
            <section className="admin-monthly" aria-label="Hasil bulan pilihan">
              <div className="admin-primary-stat">
                <span>Gambar bulan ini</span>
                <strong>{number(data.monthly.images)}</strong>
              </div>
              <div className="admin-primary-stat">
                <span>Video bulan ini</span>
                <strong>{number(data.monthly.videos)}</strong>
              </div>
              <dl className="admin-counts">
                <div>
                  <dt>Permintaan generasi</dt>
                  <dd>{number(data.monthly.requests)}</dd>
                </div>
                <div>
                  <dt>Selesai</dt>
                  <dd>{number(data.monthly.completed)}</dd>
                </div>
                <div>
                  <dt>Gagal / diblokir / dibatalkan</dt>
                  <dd>{number(data.monthly.failed)}</dd>
                </div>
                <div>
                  <dt>Belum selesai / terkonfirmasi</dt>
                  <dd>{number(data.monthly.pending)}</dd>
                </div>
              </dl>
            </section>
            <p className="admin-note">
              Bulan mengikuti waktu permintaan dalam WIB. Jumlah gambar dan
              video dihitung dari hasil yang dikonfirmasi Higgsfield saat studio
              memeriksa status. Riwayat lama di browser belum termasuk.
            </p>
            <section className="admin-section" aria-labelledby="daily-heading">
              <div className="admin-section-heading">
                <h2 id="daily-heading">Hasil per hari</h2>
                <p className="admin-legend">
                  <span>Gambar</span>
                  <span>Video</span>
                </p>
              </div>
              {!data.monthly.images && !data.monthly.videos && (
                <p className="admin-empty">
                  Belum ada hasil generasi terkonfirmasi pada bulan ini.
                </p>
              )}
              <div
                className="admin-chart"
                role="img"
                aria-label={`Grafik harian bulan ${data.month}. Total ${data.monthly.images} gambar dan ${data.monthly.videos} video. Rincian tersedia pada tabel harian.`}
              >
                {data.daily.map((day) => (
                  <div
                    className="admin-chart-day"
                    key={day.day}
                    title={`${day.day} · ${day.images} gambar · ${day.videos} video`}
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
                <summary>Lihat tabel harian</summary>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Hasil dan status generasi harian
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Tanggal</th>
                        <th scope="col">Permintaan</th>
                        <th scope="col">Gambar</th>
                        <th scope="col">Video</th>
                        <th scope="col">Selesai</th>
                        <th scope="col">Gagal / diblokir / dibatalkan</th>
                        <th scope="col">Belum selesai</th>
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
              <h2 id="totals-heading">Data tersimpan</h2>
              <dl className="admin-inventory">
                <div>
                  <dt>Total gambar</dt>
                  <dd>{number(data.totals.images)}</dd>
                </div>
                <div>
                  <dt>Total video</dt>
                  <dd>{number(data.totals.videos)}</dd>
                </div>
                <div>
                  <dt>Template prompt</dt>
                  <dd>{number(data.inventory.templates)}</dd>
                </div>
                <div>
                  <dt>Email aktif</dt>
                  <dd>{number(data.inventory.active_users)}</dd>
                </div>
                <div>
                  <dt>Permintaan URL upload bulan ini</dt>
                  <dd>{number(data.inventory.upload_requests)}</dd>
                </div>
              </dl>
              <p className="admin-note">
                {data.totals.first_recorded_at
                  ? `Pencatatan generasi pertama pada ${date(data.totals.first_recorded_at)} WIB.`
                  : "Database siap mencatat permintaan generasi berikutnya."}{" "}
                Total berlaku sejak pencatatan server diaktifkan.
              </p>
            </section>
            <div className="admin-two-columns">
              <section className="admin-section">
                <h2>Penggunaan model bulan ini</h2>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Jumlah generasi per model
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col">Permintaan</th>
                        <th scope="col">Gambar</th>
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
                          <td colSpan={4}>Belum ada penggunaan model.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className="admin-section">
                <h2>Penggunaan akun bulan ini</h2>
                <div className="admin-table-wrap">
                  <table>
                    <caption className="admin-sr">
                      Jumlah generasi per email
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Email</th>
                        <th scope="col">Permintaan</th>
                        <th scope="col">Gambar</th>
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
                          <td colSpan={4}>Belum ada aktivitas akun.</td>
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
              <h2 id="members-heading">Email yang diizinkan</h2>
              <p>
                Pengguna masuk ke ChatGPT dengan akun Google yang memakai email
                terdaftar. Admin utama adalah {data.adminEmail}.
              </p>
              <p className="admin-note">
                Untuk membuka situs privat, email yang didaftarkan di sini juga
                harus diberi akses melalui pengaturan berbagi ChatGPT Sites.
                Daftar ini membatasi akses di dalam aplikasi.
              </p>
              <form className="admin-member-form" onSubmit={addMember}>
                <div>
                  <label htmlFor="member-email">Email pengguna</label>
                  <input
                    id="member-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="nama@gmail.com"
                  />
                </div>
                <button type="submit" disabled={saving || !email.trim()}>
                  {saving ? "Menyimpan…" : "Daftarkan email"}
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
                    Pengguna terdaftar dan izin akses
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Email</th>
                      <th scope="col">Akses</th>
                      <th scope="col">Template</th>
                      <th scope="col">Terakhir terlihat dalam WIB</th>
                      <th scope="col">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.members.map((member) => (
                      <tr key={member.email}>
                        <th scope="row">
                          {member.email}
                          {member.email === data.adminEmail && (
                            <small className="admin-role">Admin utama</small>
                          )}
                        </th>
                        <td>
                          {member.enabled ? "Diizinkan" : "Dinonaktifkan"}
                        </td>
                        <td>{member.templates}</td>
                        <td>{date(member.last_seen_at)}</td>
                        <td>
                          {member.email !== data.adminEmail ? (
                            <button
                              type="button"
                              className="admin-quiet"
                              disabled={saving}
                              aria-label={`${member.enabled ? "Cabut akses" : "Aktifkan akses"} ${member.email}`}
                              onClick={() =>
                                void changeMember(
                                  "PATCH",
                                  member.email,
                                  !member.enabled,
                                )
                              }
                            >
                              {member.enabled ? "Cabut akses" : "Aktifkan"}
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
              <h2>Permintaan terbaru bulan ini</h2>
              <p className="admin-note">
                Menampilkan hingga 100 permintaan terbaru.
              </p>
              <div className="admin-table-wrap">
                <table>
                  <caption className="admin-sr">
                    Riwayat generasi terbaru
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Waktu dalam WIB</th>
                      <th scope="col">Email</th>
                      <th scope="col">Model</th>
                      <th scope="col">Status</th>
                      <th scope="col">Gambar</th>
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
                          Belum ada permintaan pada bulan ini.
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
