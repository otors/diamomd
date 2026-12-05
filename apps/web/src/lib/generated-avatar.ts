import { normalizeUsername } from "@diamomd/shared/auth";

export type GeneratedAvatar = {
  initials: string;
  hue: number;
};

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function generatedAvatar(username: string): GeneratedAvatar {
  const normalized = normalizeUsername(username);
  const initials = normalized
    .split("-")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return { initials, hue: fnv1a(normalized) % 360 };
}
