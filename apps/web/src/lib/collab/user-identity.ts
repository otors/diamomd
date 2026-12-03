const LOCAL_USER_ID_STORAGE_KEY = "diamond:collab:user-id";

export const USER_COLOR_PALETTE = [
  "#e11d48",
  "#d97706",
  "#059669",
  "#0284c7",
  "#4f46e5",
  "#9333ea",
  "#db2777",
  "#0d9488",
  "#ea580c",
  "#2563eb",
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

/** Returns the local collaborator identity published via Yjs awareness. */
export function getLocalUser(): LocalUser {
  const id = getLocalUserId();
  const { color, colorLight } = colorFromId(id);
  const suffix = String(hashString(id) % 10000).padStart(4, "0");

  // TODO(R10): substituir por nome gerado
  return {
    name: `Anônimo ${suffix}`,
    color,
    colorLight,
  };
}
