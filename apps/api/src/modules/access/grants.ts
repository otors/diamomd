import { secretLevelSchema } from "@diamomd/shared/vaults";
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import env from "../../config/env.js";
import type { SecretGrant } from "./types.js";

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
