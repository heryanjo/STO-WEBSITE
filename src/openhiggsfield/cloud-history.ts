import type { RunRecord } from "./history";

export type HistoryCursor = { time: number; id: string };
export type HistoryPage = {
  records: RunRecord[];
  cursor: HistoryCursor | null;
  accountScope: string;
};

export async function importReceipt(accountScope: string, records: RunRecord[], write = false) {
  if (!accountScope || !records.length) return false;
  const ids = [...new Set(records.map(record => record.id))].sort().join("\n");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ids));
  const fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  const key = `black-owl.history-import.${accountScope}`;
  try {
    if (write) localStorage.setItem(key, fingerprint);
    return localStorage.getItem(key) === fingerprint;
  } catch { return false; }
}

async function historyRequest<T>(
  query = "",
  method = "GET",
  data?: object,
): Promise<T> {
  const response = await fetch(`/api/history${query}`, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers: data ? { "content-type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok)
    throw new Error("Cloud history is unavailable. Please try again.");
  return response.json() as Promise<T>;
}

export function fetchHistory(cursor?: HistoryCursor) {
  const query = cursor
    ? `?${new URLSearchParams({ beforeTime: String(cursor.time), beforeId: cursor.id })}`
    : "";
  return historyRequest<HistoryPage>(query);
}

export function updateHistory(
  action: "favorite" | "archived" | "delete",
  ids: string[],
  value?: boolean,
) {
  return historyRequest<{ changed: number }>("", "PATCH", {
    action,
    ids,
    value,
  });
}

export async function changeManagedMedia(
  id: string,
  method: "POST" | "DELETE",
) {
  const response = await fetch(
    `/api/history/media?${new URLSearchParams({ id })}`,
    { method, cache: "no-store" },
  );
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => null))?.error ??
        "Managed storage is unavailable.",
    );
}

export async function importHistory(records: RunRecord[]) {
  const results: string[] = [];
  for (let offset = 0; offset < records.length; offset += 20) {
    const result = await historyRequest<{ results: string[] }>("", "POST", {
      confirmed: true,
      records: records.slice(offset, offset + 20),
    });
    results.push(...result.results);
  }
  return results;
}

export function exportMetadata(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
