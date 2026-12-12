import { defaultSchema } from "rehype-sanitize";

type SanitizeSchema = typeof defaultSchema;

const EXTRA_TAG_NAMES = [
  "details",
  "summary",
  "kbd",
  "mark",
  "u",
  "sub",
  "sup",
  "figure",
  "figcaption",
  "video",
  "audio",
  "source",
  "iframe",
] as const;

/**
 * Strict HTML sanitization schema for Markdown previews.
 * Allows safe structural/media tags and `iframe` (further restricted at render time),
 * while stripping scripts, inline styles, event handlers, and unsafe protocols.
 */
export const markdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  tagNames: Array.from(new Set([...(defaultSchema.tagNames ?? []), ...EXTRA_TAG_NAMES])),
  attributes: {
    ...(defaultSchema.attributes ?? {}),
    div: [...(defaultSchema.attributes?.div ?? []), "align"],
    p: [...(defaultSchema.attributes?.p ?? []), "align"],
    img: [...(defaultSchema.attributes?.img ?? []), "width", "height", "align"],
    td: [...(defaultSchema.attributes?.td ?? []), "colSpan", "rowSpan", "align"],
    th: [...(defaultSchema.attributes?.th ?? []), "colSpan", "rowSpan", "align"],
    details: ["open"],
    video: ["src", "controls", "width", "height", "poster", "preload", "loop", "muted", "playsInline"],
    audio: ["src", "controls", "preload", "loop", "muted"],
    source: ["src", "type"],
    iframe: ["src", "title", "width", "height", "allow", "allowFullScreen", "loading"],
  },
  protocols: {
    ...(defaultSchema.protocols ?? {}),
    src: ["http", "https"],
  },
};

const TRUSTED_EMBED_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "player.vimeo.com",
  "codepen.io",
  "www.figma.com",
  "figma.com",
  "open.spotify.com",
  "codesandbox.io",
  "stackblitz.com",
  "www.loom.com",
  "loom.com",
]);

export type SafeIframeTarget = {
  href: string;
  hostname: string;
  trusted: boolean;
};

/** Checks whether a hostname belongs to a known, trusted embed provider. */
export function isTrustedEmbedHost(hostname: string): boolean {
  return TRUSTED_EMBED_HOSTS.has(hostname.toLowerCase());
}

function normalizeYouTubeUrl(parsed: URL): URL {
  const host = parsed.hostname.toLowerCase();
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
    if (parsed.pathname === "/watch") {
      videoId = parsed.searchParams.get("v");
    } else if (parsed.pathname.startsWith("/shorts/") || parsed.pathname.startsWith("/live/")) {
      videoId = parsed.pathname.split("/").filter(Boolean)[1] ?? null;
    }
  }

  if (!videoId) return parsed;

  const embedUrl = new URL(`https://www.youtube.com/embed/${encodeURIComponent(videoId)}`);
  const start = parsed.searchParams.get("start") ?? parsed.searchParams.get("t");
  if (start) {
    const seconds = start.replace(/s$/i, "");
    if (/^\d+$/.test(seconds)) {
      embedUrl.searchParams.set("start", seconds);
    }
  }
  return embedUrl;
}

/**
 * Validates an `iframe` `src` attribute.
 * Requires `https:` and rejects same-origin URLs to prevent recursive app framing.
 */
export function parseSafeIframeUrl(src: unknown): SafeIframeTarget | null {
  if (typeof src !== "string") return null;
  const trimmed = src.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
    return null;
  }

  const normalized = normalizeYouTubeUrl(parsed);

  return {
    href: normalized.toString(),
    hostname: normalized.hostname,
    trusted: isTrustedEmbedHost(normalized.hostname),
  };
}
