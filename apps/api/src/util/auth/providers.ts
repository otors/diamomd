import { OAUTH_PROVIDERS } from "../../config/constants.js";
import env from "../../config/env.js";
import { logger } from "../../util/logger.js";

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

export type OAuthProviders = Partial<Record<OAuthProvider, OAuthCredentials>>;

function getOAuthProviders(): OAuthProviders | undefined {
  if (env.OAUTH_PROVIDERS_DISABLED) return;
  const log = logger.child({ service: "BetterAuth" });
  const result: OAuthProviders = {};
  const registered = [];

  for (const provider of OAUTH_PROVIDERS) {
    const prefix = provider.toUpperCase() as Uppercase<OAuthProvider>;
    const idKey = `${prefix}_CLIENT_ID` as const;
    const secretKey = `${prefix}_CLIENT_SECRET` as const;

    const clientId = env[idKey];
    const clientSecret = env[secretKey];

    if (clientId && clientSecret) {
      registered.push(provider);
      result[provider] = { clientId, clientSecret };
    } else if (clientId || clientSecret) {
      const missing = clientId ? secretKey : idKey;
      log.warn(`OAuth provider "${provider}" will not be registered: ${missing} is missing.`);
    }
  }

  if (registered.length !== 0) {
    log.debug("Available OAuth providers: " + registered.join(", "));
  } else {
    log.info("No OAuth providers were registered");
  }

  return result;
}

export const providers = getOAuthProviders();

export default providers;
