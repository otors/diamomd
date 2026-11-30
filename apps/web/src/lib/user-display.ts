import type { authClient } from "./auth-client";

export type SessionUser = typeof authClient.$Infer.Session.user;

export function userLabel(user: SessionUser): string {
  return user.displayUsername || user.username || user.name || user.email;
}

export function userInitial(user: SessionUser): string {
  return userLabel(user).charAt(0).toUpperCase();
}
