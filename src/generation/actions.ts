"use server";

import { cookies, headers } from "next/headers";

import { getModel, parseSettings } from "./catalog";
import type { GenerationPlane } from "./catalog/types";
import {
  MissingCredentialsError,
  PLATFORM_KEY_COOKIE,
  PLATFORM_KEY_COOKIE_OPTIONS,
  decodeCredentials,
  encodeCredentials,
  parseCredentialInput,
} from "./credentials";
import { createPlatformClient, PlatformError } from "./platform";
import type { StatusResult } from "./platform";
import { toPlatform } from "./to-platform";
import { getStudioContext } from "./studio-context";
import {
  acceptGeneration, beginGeneration, checkRequestOwner, recordGenerationStatus,
  recordUploadRequest, rejectGeneration,
} from "../../worker/statistics.mjs";

export async function savePlatformCredentials(data: unknown) {
  await getStudioContext();
  let credentials: ReturnType<typeof parseCredentialInput>;
  try {
    credentials = parseCredentialInput(data);
  } catch {
    return { error: "Paste the complete API key copied from open.higgsfield.ai without spaces." };
  }
  const jar = await cookies();
  jar.set(await platformCookieName(), encodeCredentials(credentials.apiKey), PLATFORM_KEY_COOKIE_OPTIONS);
  return { error: null };
}

export async function clearPlatformCredentials() {
  await getStudioContext();
  const jar = await cookies();
  jar.set(await platformCookieName(), "", { ...PLATFORM_KEY_COOKIE_OPTIONS, maxAge: 0 });
}

export async function hasPlatformCredentials() {
  return (await readStoredCredentials()) !== null;
}

export async function createMediaUpload(contentType: string) {
  const allowedTypes = [
    "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
    "video/mp4", "audio/wav", "audio/x-wav",
  ];
  if (!allowedTypes.includes(contentType)) {
    return { error: "Choose a JPEG, PNG, WebP, GIF, MP4 or WAV file." };
  }
  try {
    const studio = await getStudioContext();
    const upload = await createPlatformClient(await readCredentials()).createUpload(contentType);
    if (studio) await recordUploadRequest(studio.db, studio.user.id, contentType);
    return { upload };
  } catch (caught) {
    if (caught instanceof MissingCredentialsError) {
      return { error: "Connect your Higgsfield API key before uploading." };
    }
    if (caught instanceof PlatformError) {
      return { error: `Higgsfield could not prepare the upload (${caught.status}). Check your API key and try again.` };
    }
    return { error: "Could not prepare the upload. Please try again." };
  }
}

export async function submitGeneration(plane: GenerationPlane) {
  const model = getModel(plane.model);
  const parsed: GenerationPlane = {
    ...plane,
    settings: parseSettings(model, plane.settings),
  };
  const { path, body } = toPlatform(parsed);
  const studio = await getStudioContext();
  const client = createPlatformClient(await readCredentials());
  if (!studio) return client.submit(path, body);
  const id = await beginGeneration(studio.db, studio.user, model);
  let queued;
  try {
    queued = await client.submit(path, body, id);
  } catch (caught) {
    const definitive = caught instanceof PlatformError && caught.status >= 400 && caught.status < 500 && caught.status !== 408;
    await rejectGeneration(studio.db, id, definitive);
    throw caught;
  }
  await acceptGeneration(studio.db, id, queued.requestId);
  return queued;
}

/** Every request in flight, answered in one round trip. Next dispatches server
    actions one at a time per client, so a poll per run would queue ahead of the
    next submit — the fan-out belongs on this side of the call, where it is
    genuinely parallel. */
export async function getGenerationStatuses(data: unknown): Promise<StatusResult[]> {
  const requestIds = parseRequestIds(data);
  const studio = await getStudioContext();
  const client = createPlatformClient(await readCredentials());
  return Promise.all(
    requestIds.map(async (requestId): Promise<StatusResult> => {
      try {
        if (studio && !(await checkRequestOwner(studio.db, studio.user.id, requestId))) {
          return { requestId, error: "Anda tidak memiliki akses ke permintaan ini." };
        }
        const status = await client.status(requestId);
        if (studio) await recordGenerationStatus(studio.db, studio.user.id, requestId, status);
        return { requestId, status };
      } catch (caught) {
        return { requestId, error: caught instanceof Error ? caught.message : String(caught) };
      }
    }),
  );
}

async function readStoredCredentials() {
  const jar = await cookies();
  return decodeCredentials(jar.get(await platformCookieName())?.value);
}

async function platformCookieName() {
  if (process.env.NEXT_PUBLIC_STO_SITES !== "1") return PLATFORM_KEY_COOKIE;
  const user = (await headers()).get("oai-authenticated-user-id");
  if (!user) throw new Error("Sign in to use a platform key.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(user));
  return PLATFORM_KEY_COOKIE + "_" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

async function readCredentials() {
  const stored = await readStoredCredentials();
  if (!stored) throw new MissingCredentialsError();
  const baseUrl = process.env.HF_API_BASE_URL;
  if (!baseUrl) throw new Error("Missing HF_API_BASE_URL");
  return { ...stored, baseUrl };
}

function parseRequestIds(data: unknown): string[] {
  const payload = asObject(data, "Invalid status payload");
  const requestIds = payload.requestIds;
  if (!Array.isArray(requestIds) || requestIds.length === 0) {
    throw new Error("Invalid request ids");
  }
  return requestIds.map((requestId) => {
    if (typeof requestId !== "string" || !requestId) throw new Error("Invalid request id");
    return requestId;
  });
}

function asObject(data: unknown, message: string): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error(message);
  return data as Record<string, unknown>;
}
