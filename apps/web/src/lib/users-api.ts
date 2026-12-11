import { API_PREFIX } from "@diamomd/shared";
import { userProfileResponseSchema, type UserProfileResponse } from "@diamomd/shared/users";
import { readError } from "./notes-api";

export async function getUserProfile(username: string, signal?: AbortSignal): Promise<UserProfileResponse> {
  const response = await fetch(`${API_PREFIX}/users/${encodeURIComponent(username)}`, { signal });
  if (!response.ok) throw await readError(response);
  return userProfileResponseSchema.parse(await response.json());
}
