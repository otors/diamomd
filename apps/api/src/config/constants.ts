export const OAUTH_PROVIDERS = ["google", "github"] as const;
export const AUTH_BASE_PATH = "/auth" as const;

/** Set explicitly so it can't change silently with a Fastify upgrade. A8 will add a real note size limit. */
export const BODY_LIMIT_BYTES = 1024 * 1024;
