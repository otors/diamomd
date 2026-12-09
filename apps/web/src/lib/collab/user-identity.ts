import { GEM_ADJECTIVES } from "./gem-adjectives.js";
import { GEM_NAMES } from "./gem-names.js";

export { GEM_ADJECTIVES, GEM_NAMES };

const SESSION_USER_STORAGE_KEY = "diamond:collab:session-user";
const LEGACY_LOCAL_USER_ID_KEY = "diamond:collab:user-id";

// Ordenada por máxima separação de matiz; todas passam WCAG AA (>= 4.83:1) com texto #ffffff.
export const USER_COLOR_PALETTE = [
  "#dc2626", // crimson
  "#1d4ed8", // blue
  "#047857", // emerald
  "#c2410c", // orange
  "#7c3aed", // violet
  "#0e7490", // cyan
  "#a21caf", // fuchsia
  "#4d7c0f", // olive
] as const;

export type UserColor = {
  color: (typeof USER_COLOR_PALETTE)[number];
  colorLight: string;
};

export type LocalUser = UserColor & {
  name: string;
};

let memorySessionUser: LocalUser | null = null;

function clearLegacyLocalUserId(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LEGACY_LOCAL_USER_ID_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
}

function isPaletteColor(value: unknown): value is (typeof USER_COLOR_PALETTE)[number] {
  return typeof value === "string" && (USER_COLOR_PALETTE as readonly string[]).includes(value);
}

function isValidLocalUser(value: unknown): value is LocalUser {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === "string" &&
    candidate.name.trim().length > 0 &&
    isPaletteColor(candidate.color) &&
    typeof candidate.colorLight === "string" &&
    candidate.colorLight.length > 0
  );
}

function readSessionUserIdentity(): LocalUser | null {
  clearLegacyLocalUserId();

  try {
    const raw = sessionStorage.getItem(SESSION_USER_STORAGE_KEY);
    if (!raw) {
      memorySessionUser = null;
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    if (isValidLocalUser(parsed)) {
      memorySessionUser = parsed;
      return parsed;
    }

    sessionStorage.removeItem(SESSION_USER_STORAGE_KEY);
    memorySessionUser = null;
    return null;
  } catch {
    return memorySessionUser;
  }
}

/** Persists the current tab's collaborator identity in `sessionStorage`, with an in-memory fallback. */
export function saveSessionUserIdentity(user: LocalUser): void {
  clearLegacyLocalUserId();
  memorySessionUser = user;

  try {
    sessionStorage.setItem(SESSION_USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Keep the in-memory fallback when sessionStorage is unavailable or throws.
  }
}

function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministically maps a user ID to a high-contrast palette color and translucent selection color. */
export function colorFromId(id: string): UserColor {
  const index = hashString(id) % USER_COLOR_PALETTE.length;
  const color = USER_COLOR_PALETTE[index];
  // 0x38 (~22% opacity) keeps remote selections legible without obscuring underlying text.
  const colorLight = `${color}38`;
  return { color, colorLight };
}

/** Clears the in-memory session fallback (primarily for isolated unit tests). */
export function resetMemorySessionIdentity(): void {
  memorySessionUser = null;
}

function randomIndex(max: number, rng?: () => number): number {
  if (rng) {
    const sample = Math.min(Math.max(rng(), 0), 0.9999999999999999);
    return Math.floor(sample * max);
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

/** Generates a random playful gemstone display name, avoiding any names in `takenNames`. */
export function pickUniqueGemName(takenNames?: Iterable<string>, rng?: () => number): string {
  const taken = new Set(takenNames);
  const total = GEM_ADJECTIVES.length * GEM_NAMES.length;
  const start = randomIndex(total, rng);

  for (let offset = 0; offset < total; offset += 1) {
    const idx = (start + offset) % total;
    const adjective = GEM_ADJECTIVES[Math.floor(idx / GEM_NAMES.length)];
    const gem = GEM_NAMES[idx % GEM_NAMES.length];
    const candidate = `${adjective} ${gem}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  const base = `${GEM_ADJECTIVES[randomIndex(GEM_ADJECTIVES.length, rng)]} ${GEM_NAMES[randomIndex(GEM_NAMES.length, rng)]}`;
  let suffix = 2;
  while (taken.has(`${base} #${suffix}`)) {
    suffix += 1;
  }
  return `${base} #${suffix}`;
}

/** Picks a palette color avoiding `takenColors` when possible, keeping `preferredColor` if free. */
export function pickUniqueColor(
  takenColors?: Iterable<string>,
  preferredColor?: (typeof USER_COLOR_PALETTE)[number],
  rng?: () => number,
): UserColor {
  const taken = new Set(takenColors);
  const candidate =
    preferredColor && !taken.has(preferredColor)
      ? preferredColor
      : (USER_COLOR_PALETTE.find((color) => !taken.has(color)) ??
        preferredColor ??
        USER_COLOR_PALETTE[randomIndex(USER_COLOR_PALETTE.length, rng)]);

  return {
    color: candidate,
    colorLight: `${candidate}38`,
  };
}

/** Generates a random playful gemstone display name. */
export function randomGemName(rng?: () => number): string {
  return pickUniqueGemName(undefined, rng);
}

/** Returns the current tab's collaborator identity, generating and persisting one if missing or colliding. */
export function getLocalUser(takenNames?: Iterable<string>, takenColors?: Iterable<string>): LocalUser {
  const takenNameSet = takenNames ? new Set(takenNames) : null;
  const takenColorSet = takenColors ? new Set(takenColors) : null;
  const existing = readSessionUserIdentity();

  if (existing && !takenNameSet?.has(existing.name) && !takenColorSet?.has(existing.color)) {
    return existing;
  }

  const preferredColor = existing?.color ?? USER_COLOR_PALETTE[randomIndex(USER_COLOR_PALETTE.length)];
  const { color, colorLight } = takenColors
    ? pickUniqueColor(takenColors, preferredColor)
    : { color: preferredColor, colorLight: `${preferredColor}38` };

  const created: LocalUser = {
    name: existing && !takenNameSet?.has(existing.name) ? existing.name : pickUniqueGemName(takenNames),
    color,
    colorLight,
  };

  saveSessionUserIdentity(created);
  return created;
}
