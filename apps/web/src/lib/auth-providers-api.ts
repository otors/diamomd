import { API_PREFIX } from "@diamomd/shared";
import { authProvidersResponseSchema, type AuthProvidersResponse } from "@diamomd/shared/auth";
import { readError } from "./notes-api";

export async function getSocialProviders(signal?: AbortSignal): Promise<AuthProvidersResponse> {
  const response = await fetch(`${API_PREFIX}/auth/social-providers`, { signal });
  if (!response.ok) throw await readError(response);
  return authProvidersResponseSchema.parse(await response.json());
}
