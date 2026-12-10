import { API_PREFIX } from "@diamomd/shared";

export const OAUTH_PROVIDERS = ["google", "github"] as const;
export const AUTH_BASE_PATH = `${API_PREFIX}/auth` as const;

/** Set explicitly so it can't change silently with a Fastify upgrade. A8 will add a real note size limit. */
export const BODY_LIMIT_BYTES = 1024 * 1024;
