import { API_PREFIX } from "@diamomd/shared";
import { usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: window.location.origin,
  basePath: `${API_PREFIX}/auth`,
  plugins: [usernameClient()],
});
