const LOCAL_USER_ID_STORAGE_KEY = "diamond:collab:user-id";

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

export const GEM_NAMES = [
  "Diamond",
  "Amethyst",
  "Sapphire",
  "Emerald",
  "Ruby",
  "Opal",
  "Topaz",
  "Quartz",
  "Tourmaline",
  "Jade",
  "Onyx",
  "Agate",
  "Citrine",
  "Beryl",
  "Pearl",
  "Zircon",
] as const;

export const GEM_ADJECTIVES = [
  "Bold",
  "Bright",
  "Clever",
  "Cosmic",
  "Dazzling",
  "Fearless",
  "Gentle",
  "Jovial",
  "Keen",
  "Loyal",
  "Noble",
  "Radiant",
  "Serene",
  "Subtle",
  "Swift",
  "Vivid",
] as const;

export type UserColor = {
  color: (typeof USER_COLOR_PALETTE)[number];
  colorLight: string;
};

export type LocalUser = UserColor & {
  name: string;
};

let memoryFallbackId: string | null = null;

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Returns a stable local collaborator ID persisted in localStorage when available. */
export function getLocalUserId(): string {
  try {
    const existing = localStorage.getItem(LOCAL_USER_ID_STORAGE_KEY);
    if (existing) {
      memoryFallbackId = existing;
      return existing;
    }

    const created = memoryFallbackId ?? generateId();
    memoryFallbackId = created;
    localStorage.setItem(LOCAL_USER_ID_STORAGE_KEY, created);
    return created;
  } catch {
    memoryFallbackId ??= generateId();
    return memoryFallbackId;
  }
}

/** Deterministically maps a user ID to a high-contrast palette color and translucent selection color. */
export function colorFromId(id: string): UserColor {
  const index = hashString(id) % USER_COLOR_PALETTE.length;
  const color = USER_COLOR_PALETTE[index];
  // 0x38 (~22% opacity) keeps remote selections legible without obscuring underlying text.
  const colorLight = `${color}38`;
  return { color, colorLight };
}

function randomIndex(max: number): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

/** Generates a random playful gemstone display name, avoiding any names in `takenNames`. */
export function pickUniqueGemName(takenNames?: Iterable<string>): string {
  const taken = new Set(takenNames);
  const total = GEM_ADJECTIVES.length * GEM_NAMES.length;
  const start = randomIndex(total);

  for (let offset = 0; offset < total; offset += 1) {
    const idx = (start + offset) % total;
    const adjective = GEM_ADJECTIVES[Math.floor(idx / GEM_NAMES.length)];
    const gem = GEM_NAMES[idx % GEM_NAMES.length];
    const candidate = `${adjective} ${gem}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  const base = `${GEM_ADJECTIVES[randomIndex(GEM_ADJECTIVES.length)]} ${GEM_NAMES[randomIndex(GEM_NAMES.length)]}`;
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
): UserColor {
  const taken = new Set(takenColors);
  const candidate =
    preferredColor && !taken.has(preferredColor)
      ? preferredColor
      : (USER_COLOR_PALETTE.find((color) => !taken.has(color)) ??
        preferredColor ??
        USER_COLOR_PALETTE[randomIndex(USER_COLOR_PALETTE.length)]);

  return {
    color: candidate,
    colorLight: `${candidate}38`,
  };
}

/** Generates a random playful gemstone display name. */
export function randomGemName(): string {
  return pickUniqueGemName();
}

/** Returns the local collaborator identity published via Yjs awareness. */
export function getLocalUser(takenNames?: Iterable<string>, takenColors?: Iterable<string>): LocalUser {
  const id = getLocalUserId();
  const preferred = colorFromId(id);
  const { color, colorLight } = takenColors ? pickUniqueColor(takenColors, preferred.color) : preferred;

  // TODO(R10): substituir por nome gerado
  return {
    name: pickUniqueGemName(takenNames),
    color,
    colorLight,
  };
}
