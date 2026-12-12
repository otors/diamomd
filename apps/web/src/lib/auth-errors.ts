import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH } from "@diamomd/shared/auth";

export type SignUpField = "email" | "username" | "password";

export interface AuthErrorLike {
  code?: string | undefined;
  message?: string | undefined;
  status: number;
}

export interface DescribedAuthError {
  field?: SignUpField;
  message: string;
}

const GENERIC_MESSAGE = "Something went wrong on our side. Please try again.";

const BY_CODE: Record<string, (error: AuthErrorLike) => DescribedAuthError> = {
  USER_ALREADY_EXISTS: () => ({ field: "email", message: "An account with this email already exists." }),
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: () => ({
    field: "email",
    message: "An account with this email already exists.",
  }),
  INVALID_EMAIL: () => ({ field: "email", message: "Enter a valid email address." }),
  USERNAME_IS_ALREADY_TAKEN: () => ({ field: "username", message: "This username is already taken." }),
  INVALID_USERNAME: () => ({
    field: "username",
    message:
      "The username may only contain letters, numbers and single hyphens, and cannot start or end with a hyphen.",
  }),
  INVALID_DISPLAY_USERNAME: () => ({ field: "username", message: "This username is not valid." }),
  USERNAME_IS_IMMUTABLE: () => ({
    field: "username",
    message: "Your username has already been set and cannot be changed.",
  }),
  DISPLAY_USERNAME_IS_IMMUTABLE: () => ({
    field: "username",
    message: "Your username has already been set and cannot be changed.",
  }),
  USERNAME_TOO_SHORT: () => ({ field: "username", message: "Choose a username." }),
  USERNAME_TOO_LONG: () => ({
    field: "username",
    message: `The username can be at most ${USERNAME_MAX_LENGTH} characters.`,
  }),
  PASSWORD_TOO_SHORT: () => ({
    field: "password",
    message: `The password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
  }),
  PASSWORD_TOO_LONG: () => ({
    field: "password",
    message: `The password can be at most ${PASSWORD_MAX_LENGTH} characters.`,
  }),
  PASSWORD_TOO_WEAK: (error) => ({
    field: "password",
    message: error.message ?? "This password is too weak.",
  }),
  INVALID_PASSWORD: () => ({ field: "password", message: "Enter a password." }),
};

export function describeAuthError(error: AuthErrorLike): DescribedAuthError {
  const byCode = error.code ? BY_CODE[error.code] : undefined;
  if (byCode) return byCode(error);
  if (error.status === 429) return { message: "Too many attempts. Wait a moment and try again." };
  if (error.status >= 500 || error.status === 0) return { message: GENERIC_MESSAGE };
  return { message: error.message ?? GENERIC_MESSAGE };
}

const WRONG_CREDENTIALS_CODES = new Set([
  "INVALID_EMAIL_OR_PASSWORD",
  "INVALID_USERNAME_OR_PASSWORD",
  "INVALID_USERNAME",
  "USERNAME_TOO_SHORT",
  "USERNAME_TOO_LONG",
  "INVALID_EMAIL",
  "PASSWORD_TOO_LONG",
  "INVALID_PASSWORD",
]);

export function describeSignInError(error: AuthErrorLike): string {
  if (error.code && WRONG_CREDENTIALS_CODES.has(error.code)) return "Incorrect username or password.";
  return describeAuthError(error).message;
}

export function describeOAuthCallbackError(code: string): string {
  switch (code) {
    case "access_denied":
    case "cancelled":
      return "Sign-in was cancelled. Try again when you're ready.";
    case "oauth_account_not_linked":
    case "account_not_linked":
      return "An account with this email already exists. Sign in with your original method.";
    case "state_mismatch":
    case "invalid_callback":
    case "invalid_code":
      return "Your sign-in session expired. Please try again.";
    case "unable_to_create_user":
    case "signup_disabled":
      return "Could not create your account right now. Please try again.";
    default:
      return "Could not complete social sign-in. Please try again.";
  }
}

export const NETWORK_ERROR_MESSAGE = "Could not reach the server. Check your connection and try again.";
