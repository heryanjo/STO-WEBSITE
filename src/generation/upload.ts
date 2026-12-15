import { put } from "@vercel/blob/client";
import { createMediaUpload } from "./actions";

export async function uploadMedia(file: File): Promise<{ url: string }> {
  if (process.env.NEXT_PUBLIC_STO_SITES === "1") {
    const result = await createMediaUpload(file.type);
    if (result.error) throw new Error(result.error);
    const { upload } = result;
    if (!upload) throw new Error("Could not prepare the upload. Please try again.");
    const response = await fetch(upload.uploadUrl, {
      method: "PUT",
      headers: upload.headers,
      body: file,
      credentials: "omit",
    });
    if (!response.ok) throw new Error(`File upload failed (${response.status}). Please try again.`);
    return { url: upload.publicUrl };
  }
  const res = await fetch("/api/blob", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "blob.generate-client-token",
      payload: { pathname: file.name, clientPayload: null, multipart: false },
    }),
  });
  if (!res.ok) throw new Error("Failed to retrieve the client token");
  const { clientToken, pathname } = (await res.json()) as {
    clientToken?: unknown;
    pathname?: unknown;
  };
  if (typeof clientToken !== "string" || typeof pathname !== "string") {
    throw new Error("Failed to retrieve the client token");
  }
  const blob = await put(pathname, file, { access: "public", token: clientToken });
  return { url: blob.url };
}
