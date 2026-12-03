const LOCAL_USER_ID_STORAGE_KEY = "diamond:collab:user-id";

export const USER_COLOR_PALETTE = [
  "#e11d48",
  "#b45309",
  "#047857",
  "#0369a1",
  "#4f46e5",
  "#9333ea",
  "#be185d",
  "#0f766e",
  "#c2410c",
  "#2563eb",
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

/** Generates a random playful gemstone display name. */
export function randomGemName(): string {
  const adjective = GEM_ADJECTIVES[randomIndex(GEM_ADJECTIVES.length)];
  const gem = GEM_NAMES[randomIndex(GEM_NAMES.length)];
  return `${adjective} ${gem}`;
}

/** Returns the local collaborator identity published via Yjs awareness. */
export function getLocalUser(): LocalUser {
  const id = getLocalUserId();
  const { color, colorLight } = colorFromId(id);

  // TODO(R10): substituir por nome gerado
  return {
    name: randomGemName(),
    color,
    colorLight,
  };
}
