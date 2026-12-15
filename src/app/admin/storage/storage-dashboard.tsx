"use client";

import { useEffect, useState, type FormEvent } from "react";
import { exportMetadata } from "../../../openhiggsfield/cloud-history";
import { saveFile } from "../../../openhiggsfield/download";

type Pricing = Record<
  | "allocation"
  | "siteWithDatabase"
  | "databasePerGiB"
  | "filesPerGiB"
  | "trafficPer100k"
  | "customDomain"
  | "estimatedRequests",
  number
>;
type Settings = {
  mode: "Free" | "Smart" | "Archive";
  limit: number;
  retentionDays: number;
  autoCleanup: boolean;
};
type StorageReport = {
  mode: string;
  managedBytes: number;
  managedFiles: number;
  externalR2: string;
  cleanup: string;
  managedCapacity: number;
  r2Endpoint: string | null;
  storage: Settings;
  managedTotals: {
    protected_bytes: number;
    image_bytes: number;
    video_bytes: number;
    cleanup_bytes: number;
    transfers: number;
  };
  pricing: Pricing;
  pricingDate: string;
  inventory: {
    records: number;
    provider_links: number;
    archived: number;
    expired: number;
    payload_bytes: number;
  };
  activity: { id: string; actor: string; action: string; created_at: number }[];
};
type Media = {
  id: string;
  email: string | null;
  status: string;
  kind: string;
  model: string;
  createdAt: number;
  expiresAt: number | null;
  favorite: boolean;
  archived: boolean;
  urls: string[];
  managedKey: string | null;
  bytes: number | null;
  keepForever: boolean;
};

const labels: Record<keyof Pricing, string> = {
  allocation: "Monthly allocation for this site",
  siteWithDatabase: "Site with database per month",
  databasePerGiB: "Database per GiB-month",
  filesPerGiB: "Managed files per GiB-month",
  trafficPer100k: "Traffic per 100,000 requests",
  customDomain: "Custom domain per month",
  estimatedRequests: "Estimated monthly requests",
};
const date = (value: number) =>
  new Date(value).toLocaleString("en-GB", {
    timeZone: "Asia/Jakarta",
    dateStyle: "medium",
    timeStyle: "short",
  });

async function request(path: string, options?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...options });
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => null))?.error ??
        "Could not load storage data.",
    );
  return response.json();
}

export function StorageDashboard({ className }: { className: string }) {
  const [report, setReport] = useState<StorageReport>();
  const [pricing, setPricing] = useState<Pricing>();
  const [settings, setSettings] = useState<Settings>();
  const [media, setMedia] = useState<Media[]>([]);
  const [filters, setFilters] = useState({
    search: "",
    kind: "",
    state: "",
    backend: "",
    from: "",
    through: "",
  });
  const [query, setQuery] = useState(filters);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [transfer, setTransfer] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void request("/api/admin/storage", { signal: controller.signal })
      .then((data: StorageReport) => {
        setReport(data);
        setPricing(data.pricing);
        setSettings(data.storage);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught.message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setSelected([]);
    const params = new URLSearchParams({ ...query, page: String(page) });
    void request(`/api/admin/storage/media?${params}`, {
      signal: controller.signal,
    })
      .then((data) => {
        setMedia(data.rows);
        setHasMore(data.hasMore);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [query, page]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!pricing || !report) return;
    setError("");
    try {
      await request("/api/admin/storage", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(pricing),
      });
      setReport(await request("/api/admin/storage"));
      setNotice("Pricing assumptions saved.");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save pricing.",
      );
    }
  }

  const estimated =
    report &&
    report.pricing.siteWithDatabase +
      report.pricing.customDomain +
      (report.pricing.estimatedRequests / 100000) *
        report.pricing.trafficPer100k +
      (report.inventory.payload_bytes / 1073741824) *
        report.pricing.databasePerGiB;
  const utilization = report
    ? report.managedCapacity
      ? report.managedBytes / report.managedCapacity
      : Number(report.managedBytes > 0)
    : 0;
  const size = (bytes: number) => `${(bytes / 1048576).toFixed(2)} MiB`;

  async function storageOperation(path: string, body: object) {
    setError("");
    try {
      const result = await request(`/api/admin/storage/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      setNotice(
        path === "test"
          ? "R2 connection successful."
          : path === "mode"
            ? "Storage settings saved."
            : path === "reconcile"
              ? `${result.resolved} of ${result.inspected} transfers reconciled.`
              : path === "delete"
                ? `${result.deleted} managed files deleted, ${result.failed} skipped or failed, ${size(result.bytes)} recovered.`
                : `${result.files} eligible, ${size(result.bytes)} estimated, ${result.deleted} deleted, ${size(result.recovered)} recovered, ${result.failed} failed.`,
      );
      const next = await request("/api/admin/storage");
      setReport(next);
      if (path === "mode") setSettings(next.storage);
      if (path === "delete") setQuery((current) => ({ ...current }));
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Storage operation failed.",
      );
    }
  }

  const selection = selected
    .map((index) => media[Number(index)])
    .filter(Boolean);
  function deleteSelected() {
    const managed = selection.filter((row) => row.managedKey);
    const protectedCount = managed.filter((row) => row.keepForever).length;
    const bytes = managed.reduce((total, row) => total + (row.bytes ?? 0), 0);
    if (
      !managed.length ||
      !window.confirm(
        `Delete ${managed.length} managed copies (${size(bytes)}), including ${protectedCount} Keep Forever files? History and provider links will be retained.`,
      )
    )
      return;
    void (async () => {
      for (let offset = 0; offset < managed.length; offset += 20) {
        await storageOperation("delete", {
          keys: managed.slice(offset, offset + 20).map((row) => row.managedKey),
          confirm: true,
          confirmProtected: protectedCount > 0,
        });
      }
    })();
  }

  async function downloadSelected() {
    let failed = 0;
    let skipped = 0;
    for (const [index, row] of selection.entries()) {
      setTransfer(`Downloading ${index + 1} of ${selection.length}…`);
      const url = row.managedKey
        ? `/api/admin/storage/file?${new URLSearchParams({ key: row.managedKey })}`
        : !row.expiresAt || row.expiresAt > Date.now()
          ? row.urls[0]
          : undefined;
      if (!url) {
        skipped++;
        continue;
      }
      const filename =
        `${new Date(row.createdAt).toISOString().slice(0, 10)}-${row.model}-${row.id}`.replace(
          /[^a-zA-Z0-9._-]/g,
          "-",
        );
      if (
        !(await saveFile(
          url,
          `${filename}.${row.kind === "video" ? "mp4" : "png"}`,
        ))
      )
        failed++;
    }
    setTransfer(
      `${selection.length - failed - skipped} downloaded, ${skipped} unavailable, ${failed} failed. Open refused files individually.`,
    );
  }

  return (
    <div className={`studio-admin ${className}`}>
      <header className="admin-header">
        <a className="admin-brand" href="/admin">
          <img src="/brand/bo-mark-sm.png" width="40" height="40" alt="" />
          Black Owl Admin
        </a>
        <nav aria-label="Admin">
          <a href="/admin">Overview</a>
          <a href="#media">Media</a>
          <a href="#usage">Usage and cost</a>
          <a href="#activity">Activity</a>
        </nav>
      </header>
      <main>
        <h1>Storage and usage</h1>
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        {!report && !error && <p role="status">Loading storage report…</p>}
        {report && (
          <>
            <dl className="admin-inventory">
              <div>
                <dt>Storage mode</dt>
                <dd>{report.mode}</dd>
              </div>
              <div>
                <dt>Managed files</dt>
                <dd>{report.managedFiles}</dd>
              </div>
              <div>
                <dt>Committed and reserved</dt>
                <dd>{size(report.managedBytes)}</dd>
              </div>
              <div>
                <dt>Capacity remaining</dt>
                <dd>
                  {report.mode === "Free"
                    ? "Disabled"
                    : size(
                        Math.max(
                          0,
                          report.managedCapacity - report.managedBytes,
                        ),
                      )}
                </dd>
              </div>
              <div>
                <dt>Provider links</dt>
                <dd>{report.inventory.provider_links}</dd>
              </div>
              <div>
                <dt>Known expired records</dt>
                <dd>{report.inventory.expired}</dd>
              </div>
              <div>
                <dt>Local archives confirmed</dt>
                <dd>{report.inventory.archived}</dd>
              </div>
            </dl>
            {report.mode !== "Free" && (
              <p>
                <label htmlFor="storage-utilization">
                  Managed capacity used ({Math.round(utilization * 100)}%)
                </label>
                <progress
                  id="storage-utilization"
                  max={1}
                  value={Math.min(utilization, 1)}
                />
              </p>
            )}
            {report.mode !== "Free" && utilization >= 0.8 && (
              <p className="admin-error" role="status">
                {utilization >= 1
                  ? "Storage full"
                  : utilization >= 0.9
                    ? "Storage capacity critical"
                    : "Storage capacity warning"}
                . Preview cleanup or download backups.
              </p>
            )}
            <p className="admin-note">
              Provider file sizes are unavailable. History payloads contain{" "}
              {size(report.inventory.payload_bytes)} of JSON. Total database
              usage, including indexes, is unavailable.
            </p>
            <p className="admin-note">
              Managed images {size(report.managedTotals.image_bytes)} · videos{" "}
              {size(report.managedTotals.video_bytes)} · Keep Forever{" "}
              {size(report.managedTotals.protected_bytes)} · eligible for
              cleanup {size(report.managedTotals.cleanup_bytes)} · pending or
              uncertain transfers {report.managedTotals.transfers}.
            </p>
            <section className="admin-section" id="media">
              <h2>Media records</h2>
              <form
                className="admin-media-filter"
                onSubmit={(event) => {
                  event.preventDefault();
                  setPage(0);
                  setQuery({ ...filters });
                }}
              >
                <div>
                  <label htmlFor="media-search">Email or model</label>
                  <input
                    id="media-search"
                    value={filters.search}
                    onChange={(e) =>
                      setFilters({ ...filters, search: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label htmlFor="media-kind">Type</label>
                  <select
                    id="media-kind"
                    value={filters.kind}
                    onChange={(e) =>
                      setFilters({ ...filters, kind: e.target.value })
                    }
                  >
                    <option value="">All</option>
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="media-state">Status</label>
                  <select
                    id="media-state"
                    value={filters.state}
                    onChange={(e) =>
                      setFilters({ ...filters, state: e.target.value })
                    }
                  >
                    <option value="">All</option>
                    <option value="archived">Archived</option>
                    <option value="expired">Expired</option>
                    <option value="failed">Failed</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="media-backend">Storage</label>
                  <select
                    id="media-backend"
                    value={filters.backend}
                    onChange={(e) =>
                      setFilters({ ...filters, backend: e.target.value })
                    }
                  >
                    <option value="">All</option>
                    <option value="r2">R2</option>
                    <option value="provider">Provider</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="media-start">From</label>
                  <input
                    id="media-start"
                    type="date"
                    value={filters.from}
                    onChange={(e) =>
                      setFilters({ ...filters, from: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label htmlFor="media-end">Through</label>
                  <input
                    id="media-end"
                    type="date"
                    value={filters.through}
                    onChange={(e) =>
                      setFilters({ ...filters, through: e.target.value })
                    }
                  />
                </div>
                <button type="submit" disabled={busy}>
                  Filter
                </button>
              </form>
              {busy && <p role="status">Loading media…</p>}
              <div className="admin-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th>Model</th>
                      <th>Owner</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Created (WIB)</th>
                      <th>Expires (WIB)</th>
                      <th>Storage</th>
                      <th>File</th>
                    </tr>
                  </thead>
                  <tbody>
                    {media.map((row, index) => (
                      <tr key={`${row.email}-${row.id}-${index}`}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.model} ${row.id}`}
                            checked={selected.includes(String(index))}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked
                                  ? [...selected, String(index)]
                                  : selected.filter(
                                      (id) => id !== String(index),
                                    ),
                              )
                            }
                          />
                        </td>
                        <th scope="row">{row.model}</th>
                        <td>{row.email ?? "Unavailable"}</td>
                        <td>{row.kind}</td>
                        <td>
                          {row.archived
                            ? "Archived"
                            : row.expiresAt &&
                                row.expiresAt <= Date.now() &&
                                !row.managedKey
                              ? "Expired"
                              : row.status}
                          {row.favorite ? " · Favorite" : ""}
                          {row.keepForever ? " · Keep Forever" : ""}
                        </td>
                        <td>{date(row.createdAt)}</td>
                        <td>
                          {row.expiresAt ? date(row.expiresAt) : "Unknown"}
                        </td>
                        <td>
                          {row.managedKey
                            ? `R2 · ${size(row.bytes ?? 0)}`
                            : "Provider · size unknown"}
                        </td>
                        <td>
                          {row.managedKey ? (
                            <a
                              href={`/api/admin/storage/file?${new URLSearchParams({ key: row.managedKey })}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open managed
                            </a>
                          ) : row.urls[0] &&
                            (!row.expiresAt || row.expiresAt > Date.now()) ? (
                            <a
                              href={row.urls[0]}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open provider
                            </a>
                          ) : (
                            "Unavailable"
                          )}
                        </td>
                      </tr>
                    ))}
                    {!busy && !media.length && (
                      <tr>
                        <td colSpan={9}>No matching records.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="admin-note">
                <button
                  type="button"
                  disabled={busy || !media.length}
                  onClick={() =>
                    setSelected(media.map((_, index) => String(index)))
                  }
                >
                  Select this page
                </button>{" "}
                <button
                  type="button"
                  disabled={!selection.length}
                  onClick={() => void downloadSelected()}
                >
                  Download selected
                </button>{" "}
                <button
                  type="button"
                  disabled={!selection.some((row) => row.managedKey)}
                  onClick={deleteSelected}
                >
                  Delete managed copies
                </button>
              </p>
              {transfer && (
                <p role="status" className="admin-note">
                  {transfer}
                </p>
              )}
              <p className="admin-note">
                <button
                  type="button"
                  disabled={busy || page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </button>{" "}
                <button
                  type="button"
                  disabled={busy || !hasMore}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>{" "}
                <button
                  type="button"
                  disabled={busy || !media.length}
                  onClick={() =>
                    exportMetadata("black-owl-media-page.json", media)
                  }
                >
                  Export this page
                </button>
              </p>
            </section>
            <section className="admin-section">
              <h2>Storage settings and cleanup</h2>
              <p>
                External R2: {report.externalR2}. {report.cleanup}. Provider
                URLs follow Higgsfield retention.
              </p>
              {report.r2Endpoint && (
                <p className="admin-note">{report.r2Endpoint}</p>
              )}
              <p className="admin-note">
                The app caps R2 at 8 GB. Cloudflare Standard includes 10
                GB-month across the account. ChatGPT Sites binary media storage
                is disabled. Opportunistic cleanup requires site traffic.
              </p>
              {settings && (
                <form
                  className="admin-member-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (
                      settings.mode === "Free" ||
                      window.confirm(
                        "Enable managed R2 storage? Provider charges can apply outside the Cloudflare account allowance.",
                      )
                    ) {
                      void storageOperation("mode", {
                        ...settings,
                        confirm: true,
                      });
                    }
                  }}
                >
                  <div>
                    <label htmlFor="storage-mode">Mode</label>
                    <select
                      id="storage-mode"
                      value={settings.mode}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          mode: e.target.value as Settings["mode"],
                        })
                      }
                    >
                      <option>Free</option>
                      <option>Smart</option>
                      <option>Archive</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="storage-limit">Limit (GB)</label>
                    <input
                      id="storage-limit"
                      type="number"
                      min="0"
                      max="8"
                      step=".01"
                      required
                      value={settings.limit / 1e9}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          limit: Math.round(e.target.valueAsNumber * 1e9),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="storage-retention">Retention (days)</label>
                    <input
                      id="storage-retention"
                      type="number"
                      min="1"
                      max="90"
                      required
                      value={settings.retentionDays}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          retentionDays: e.target.valueAsNumber,
                        })
                      }
                    />
                  </div>
                  <label>
                    <input
                      type="checkbox"
                      checked={settings.autoCleanup}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          autoCleanup: e.target.checked,
                        })
                      }
                    />{" "}
                    Auto cleanup
                  </label>
                  <button type="submit">Save storage settings</button>
                </form>
              )}
              <p className="admin-note">
                <button
                  type="button"
                  onClick={() => void storageOperation("test", {})}
                >
                  Test R2 connection
                </button>{" "}
                <button
                  type="button"
                  onClick={() => void storageOperation("cleanup", {})}
                >
                  Preview cleanup
                </button>{" "}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete up to 20 expired, unprotected managed files? Their history will stay.",
                      )
                    )
                      void storageOperation("cleanup", { confirm: true });
                  }}
                >
                  Run cleanup
                </button>
              </p>
              <p className="admin-note">
                <button
                  type="button"
                  onClick={() => void storageOperation("reconcile", {})}
                >
                  Reconcile pending transfers
                </button>
              </p>
              {notice && (
                <p role="status" className="admin-success">
                  {notice}
                </p>
              )}
            </section>
            <section className="admin-section" id="usage">
              <h2>Usage and cost</h2>
              <p>
                Estimated monthly Sites usage:{" "}
                <strong>{estimated?.toFixed(2)} credits</strong> of{" "}
                {report.pricing.allocation} allocated to this site.
              </p>
              <p className="admin-note">
                Assumptions dated {report.pricingDate}. Database estimate uses
                history JSON size only. Account balance, actual traffic, Codex
                credits, and Higgsfield charges are unavailable here.
              </p>
              <form onSubmit={save}>
                <dl className="admin-inventory">
                  {pricing &&
                    (Object.keys(labels) as Array<keyof Pricing>).map((key) => (
                      <div key={key}>
                        <dt>
                          <label htmlFor={key}>{labels[key]}</label>
                        </dt>
                        <dd>
                          <input
                            id={key}
                            type="number"
                            min={0}
                            max={1e9}
                            step="any"
                            required
                            value={pricing[key]}
                            onChange={(e) =>
                              setPricing({
                                ...pricing,
                                [key]: e.target.valueAsNumber,
                              })
                            }
                          />
                        </dd>
                      </div>
                    ))}
                </dl>
                <button type="submit">Save estimates</button>
              </form>
            </section>
            <section className="admin-section" id="activity">
              <h2>Activity and export</h2>
              <button
                type="button"
                onClick={() =>
                  exportMetadata("black-owl-storage-report.json", report)
                }
              >
                Export storage report
              </button>
              <div className="admin-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Administrator</th>
                      <th>Action</th>
                      <th>Date (WIB)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.activity.map((row) => (
                      <tr key={row.id}>
                        <td>{row.actor}</td>
                        <td>{row.action}</td>
                        <td>{date(row.created_at)}</td>
                      </tr>
                    ))}
                    {!report.activity.length && (
                      <tr>
                        <td colSpan={3}>No settings changes recorded.</td>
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
