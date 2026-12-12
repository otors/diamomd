import { API_PREFIX } from "@diamomd/shared";
import {
  invalidSecretErrorSchema,
  rateLimitedErrorSchema,
  resolvePathResponseSchema,
  unlockNodeResponseSchema,
  type ResolvePathResponse,
  type SecretLevel,
  type UnlockNodeResponse,
} from "@diamomd/shared/vaults";
import { ApiError, readError } from "./notes-api.js";

export type UnlockAttemptResult =
  | { status: "ok"; data: UnlockNodeResponse }
  | { status: "invalid"; remainingAttempts: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "unavailable" };

/**
 * Resolves a Treasure path on the server without leaking hidden structure.
 * Returns `null` on 404 so callers render the standard Not Found view.
 */
export async function resolveTreasurePath(
  username: string,
  treasure: string,
  path?: string,
  signal?: AbortSignal,
): Promise<ResolvePathResponse | null> {
  const base = `${API_PREFIX}/users/${encodeURIComponent(username)}/treasures/${encodeURIComponent(treasure)}/resolve`;
  const url = path ? `${base}?path=${encodeURIComponent(path)}` : base;
  const response = await fetch(url, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw await readError(response);
  return resolvePathResponseSchema.parse(await response.json());
}

async function parseUnlockResponse(response: Response): Promise<UnlockAttemptResult> {
  if (response.ok) {
    return { status: "ok", data: unlockNodeResponseSchema.parse(await response.json()) };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }

  // 401 on unlock means wrong secret, never an expired auth session.
  if (response.status === 401) {
    const parsed = invalidSecretErrorSchema.safeParse(body);
    return {
      status: "invalid",
      remainingAttempts: parsed.success ? parsed.data.remainingAttempts : 0,
    };
  }

  if (response.status === 429) {
    const parsed = rateLimitedErrorSchema.safeParse(body);
    const headerSeconds = Number(response.headers.get("retry-after"));
    const retryAfterSeconds = parsed.success
      ? parsed.data.retryAfterSeconds
      : Number.isFinite(headerSeconds) && headerSeconds > 0
        ? Math.ceil(headerSeconds)
        : 60;
    return { status: "rate_limited", retryAfterSeconds };
  }

  return { status: "unavailable" };
}

export async function unlockByPath({
  username,
  treasure,
  path,
  secret,
  signal,
}: {
  username: string;
  treasure: string;
  path?: string;
  secret: string;
  signal?: AbortSignal;
}): Promise<UnlockAttemptResult> {
  try {
    const response = await fetch(
      `${API_PREFIX}/users/${encodeURIComponent(username)}/treasures/${encodeURIComponent(treasure)}/unlock`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(path ? { secret, path } : { secret }),
        signal,
      },
    );
    return await parseUnlockResponse(response);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return { status: "unavailable" };
  }
}

export async function unlockByNodeId({
  nodeId,
  secret,
  level,
  signal,
}: {
  nodeId: string;
  secret: string;
  level: SecretLevel;
  signal?: AbortSignal;
}): Promise<UnlockAttemptResult> {
  try {
    const response = await fetch(`${API_PREFIX}/nodes/${encodeURIComponent(nodeId)}/unlock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, level }),
      signal,
    });
    return await parseUnlockResponse(response);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    if (error instanceof ApiError) return { status: "unavailable" };
    return { status: "unavailable" };
  }
}
