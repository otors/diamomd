import { USERNAME_MAX_LENGTH } from "@diamomd/shared/auth";

export function isLocalPath(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && !/^\/[/\\]/.test(value);
}

export function buildGoogleAuthPath(redirectTo?: string): string {
  if (!redirectTo || !isLocalPath(redirectTo)) return "/googleauth";
  return `/googleauth?redirect=${encodeURIComponent(redirectTo)}`;
}

export function suggestUsernameFromUser(user: { name?: string | null; email?: string | null }): string {
  const emailLocal = user.email?.split("@")[0] ?? "";
  const raw = (user.name?.trim() || emailLocal).trim();
  if (!raw) return "";

  const sanitized = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, USERNAME_MAX_LENGTH)
    .replace(/-+$/g, "");

  return sanitized;
}

export function toMessages(errors: readonly unknown[]) {
  return errors.map((error) => ({
    message: typeof error === "string" ? error : (error as { message?: string } | undefined)?.message,
  }));
}

interface LiveValidatedField {
  state: { meta: { isBlurred: boolean } };
  form: { state: { submissionAttempts: number } };
  handleBlur: () => void;
  validate: (cause: "change") => unknown;
}

export function validatesLive(field: LiveValidatedField) {
  return field.state.meta.isBlurred || field.form.state.submissionAttempts > 0;
}

export function blurAndValidate(field: LiveValidatedField) {
  field.handleBlur();
  void field.validate("change");
}

export function describedBy(...ids: (string | false)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}
