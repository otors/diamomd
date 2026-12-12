import { secretLevelSchema } from "@diamomd/shared/vaults";
import type { FastifyRequest } from "fastify";
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import env from "../../config/env.js";
import type { SecretGrant } from "./types.js";

export const GRANT_COOKIE_NAME = "diamomd_grant";
export const MAX_GRANT_COOKIE_BYTES = 4096;
export const MAX_GRANTS_PER_COOKIE = 16;
export const GRANT_COOKIE_SEPARATOR = ",";

/**
 * Session cookie scoped to the governing node(s) so unlocking a folder covers
 * its descendants and the browser sends it automatically on HTTP and WebSocket
 * upgrade requests.
 */
export const GRANT_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: env.NODE_ENV === "production",
  path: "/",
};

const KEY = Buffer.from(hkdfSync("sha256", env.BETTER_AUTH_SECRET, "", "diamomd secret grant", 32));

const grantSchema = z.object({
  nodeId: z.uuid(),
  level: secretLevelSchema,
  secretId: z.uuid(),
});

function sign(payload: string): Buffer {
  return createHmac("sha256", KEY).update(payload).digest();
}

export function signGrant(grant: SecretGrant): string {
  const payload = Buffer.from(
    JSON.stringify({ nodeId: grant.nodeId, level: grant.level, secretId: grant.secretId }),
  ).toString("base64url");
  return `${payload}.${sign(payload).toString("base64url")}`;
}

/** Only checks the signature: whether the grant still matches the node's current secret is the resolver's job. */
export function verifyGrant(token: string): SecretGrant | null {
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length > 0) return null;

  const expected = sign(payload);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    const parsed = grantSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Reads signed secret grants from the request cookie, discarding invalid
 * tokens and enforcing byte/count bounds without logging token contents.
 */
export function extractGrants(request: Pick<FastifyRequest, "cookies">): SecretGrant[] {
  const raw = request.cookies?.[GRANT_COOKIE_NAME];
  if (typeof raw !== "string" || raw.length === 0 || Buffer.byteLength(raw, "utf8") > MAX_GRANT_COOKIE_BYTES) {
    return [];
  }

  const grants: SecretGrant[] = [];
  const seen = new Set<string>();
  const tokens = raw.split(GRANT_COOKIE_SEPARATOR, MAX_GRANTS_PER_COOKIE);
  for (const token of tokens) {
    if (!token) continue;
    const grant = verifyGrant(token);
    if (!grant) continue;
    const key = `${grant.nodeId}:${grant.level}:${grant.secretId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    grants.push(grant);
  }
  return grants;
}

/**
 * Merges a newly issued grant into the existing cookie grants, replacing any
 * prior grant for the same `(nodeId, level)` and evicting the oldest entries
 * if `MAX_GRANTS_PER_COOKIE` or `MAX_GRANT_COOKIE_BYTES` would be exceeded.
 */
export function buildGrantsCookieValue(existingGrants: readonly SecretGrant[], nextGrant: SecretGrant): string {
  const merged = existingGrants.filter((g) => !(g.nodeId === nextGrant.nodeId && g.level === nextGrant.level));
  merged.push(nextGrant);
  const bounded = merged.slice(-MAX_GRANTS_PER_COOKIE);

  let tokens = bounded.map(signGrant);
  let value = tokens.join(GRANT_COOKIE_SEPARATOR);
  while (tokens.length > 1 && Buffer.byteLength(value, "utf8") > MAX_GRANT_COOKIE_BYTES) {
    tokens = tokens.slice(1);
    value = tokens.join(GRANT_COOKIE_SEPARATOR);
  }
  return value;
}
