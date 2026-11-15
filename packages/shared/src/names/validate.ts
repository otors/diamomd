import { isNodeExtension } from "./extensions.js";
import { FORBIDDEN_CHARACTERS, FORBIDDEN_SEQUENCES, MAX_NAME_BYTES, MAX_PATH_BYTES, MAX_SEGMENTS } from "./limits.js";

/** Stable codes: use these for UI copy, translations and tests. `message` is English, for logs and API errors. */
export const NAME_ERROR_CODES = [
  "empty",
  "dot_segment",
  "invalid_character",
  "surrounding_whitespace",
  "leading_dot",
  "trailing_dot",
  "typed_extension",
  "too_long",
  "too_many_segments",
  "path_too_long",
  "malformed_encoding",
] as const;

export type NameErrorCode = (typeof NAME_ERROR_CODES)[number];

export interface NameError {
  code: NameErrorCode;
  message: string;
  /** Index of the offending segment, for path validation. */
  segmentIndex?: number;
}

export interface ParsedName {
  /** Canonical form, used only for uniqueness: NFC(toLowerCase(NFC(displayName))). */
  name: string;
  /** What the user typed or imported, NFC-normalized, casing kept. */
  displayName: string;
}

export type NameResult = ({ ok: true } & ParsedName) | { ok: false; error: NameError };
export type PathResult = { ok: true; segments: ParsedName[] } | { ok: false; error: NameError };

/**
 * Length of a string in UTF-8 bytes. Written out instead of using `TextEncoder` so this
 * package needs neither DOM nor Node type definitions. An unpaired surrogate counts as 3
 * bytes, the same as `TextEncoder` (it encodes U+FFFD).
 */
export function utf8Bytes(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit < 0x80) {
      bytes += 1;
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

const fail = (code: NameErrorCode, message: string): { ok: false; error: NameError } => ({
  ok: false,
  error: { code, message },
});

/** True if the string has a C0/C1 control character (NUL, tab, newline, DEL, U+0080–U+009F). */
function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit <= 0x1f || (unit >= 0x7f && unit <= 0x9f)) return true;
  }
  return false;
}

/** True if the string has an unpaired UTF-16 surrogate (not valid Unicode text). */
function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
      else return true;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/** Canonical form used for uniqueness. Locale-independent on purpose. */
export function canonicalize(displayName: string): string {
  return displayName.normalize("NFC").toLowerCase().normalize("NFC");
}

/**
 * Validates one name (one path segment, already decoded).
 * Returns both forms on success, or the first rule that failed.
 */
export function validateName(input: string): NameResult {
  if (input === "") return fail("empty", "The name cannot be empty.");
  if (input === "." || input === "..") return fail("dot_segment", `The name cannot be "${input}".`);

  // Cheap guard before any heavy work: UTF-8 bytes are never fewer than UTF-16 code units.
  if (input.length > MAX_NAME_BYTES) return tooLong();

  if (hasLoneSurrogate(input)) return fail("invalid_character", "The name contains invalid Unicode text.");
  if (hasControlCharacter(input)) return fail("invalid_character", "The name cannot contain control characters.");

  for (const character of FORBIDDEN_CHARACTERS) {
    if (input.includes(character)) return fail("invalid_character", `The name cannot contain "${character}".`);
  }
  for (const sequence of FORBIDDEN_SEQUENCES) {
    if (input.includes(sequence)) return fail("invalid_character", `The name cannot contain "${sequence}".`);
  }

  const displayName = input.normalize("NFC");

  if (/^\s|\s$/u.test(displayName)) {
    return fail("surrounding_whitespace", "The name cannot start or end with a space.");
  }
  if (displayName.startsWith(".")) return fail("leading_dot", 'The name cannot start with a ".".');
  if (displayName.endsWith(".")) return fail("trailing_dot", 'The name cannot end with a ".".');

  const name = canonicalize(displayName);

  // A typed "photo.png" would collide with an imported image of the same name.
  // Only the importer splits extensions, never the user.
  const lastDot = name.lastIndexOf(".");
  if (lastDot !== -1 && isNodeExtension(name.slice(lastDot + 1))) {
    return fail(
      "typed_extension",
      `The name cannot end with ".${name.slice(lastDot + 1)}"; extensions are managed by Diamo.`,
    );
  }

  // Lowercasing can lengthen a name (e.g. "İ" becomes "i" + U+0307), so check both forms.
  if (Math.max(utf8Bytes(displayName), utf8Bytes(name)) > MAX_NAME_BYTES) return tooLong();

  return { ok: true, name, displayName };
}

function tooLong() {
  return fail("too_long", `The name is too long (maximum ${MAX_NAME_BYTES} bytes).`);
}

/**
 * Validates already-decoded segments. Each entry is exactly one segment, so a "/" inside an
 * entry is rejected as an invalid character instead of being treated as a separator.
 */
export function parseSegments(segments: readonly string[]): PathResult {
  if (segments.length > MAX_SEGMENTS) {
    return fail("too_many_segments", `The path has too many levels (maximum ${MAX_SEGMENTS}).`);
  }

  const parsed: ParsedName[] = [];
  for (const [index, segment] of segments.entries()) {
    const result = validateName(segment);
    if (!result.ok) return { ok: false, error: { ...result.error, segmentIndex: index } };
    parsed.push({ name: result.name, displayName: result.displayName });
  }

  const displayBytes = utf8Bytes(parsed.map((s) => s.displayName).join("/"));
  const canonicalBytes = utf8Bytes(parsed.map((s) => s.name).join("/"));
  if (Math.max(displayBytes, canonicalBytes) > MAX_PATH_BYTES) {
    return fail("path_too_long", `The path is too long (maximum ${MAX_PATH_BYTES} bytes).`);
  }

  return { ok: true, segments: parsed };
}

/**
 * Validates a path made of already-decoded names joined by "/" — for example text typed in
 * the landing page input. An empty segment (leading, trailing or doubled "/") is rejected.
 * Do NOT use this on a path that was percent-decoded as a whole: a decoded "%2F" would
 * become a separator. Use `parseEncodedPath` for URL paths instead.
 */
export function parsePath(path: string): PathResult {
  // Same guard as for names: bytes are never fewer than code units.
  if (path.length > MAX_PATH_BYTES)
    return fail("path_too_long", `The path is too long (maximum ${MAX_PATH_BYTES} bytes).`);
  return parseSegments(path.split("/"));
}

/**
 * Validates the percent-encoded path of a URL (without the "/a" or "/u/:username" prefix).
 * Splits on "/" FIRST and then decodes each segment exactly once, so "%2F" stays inside its
 * segment (and is rejected), "%2e%2e" is rejected as "..", and "%252e" is the literal text
 * "%2e" (never decoded twice). "+" is not a space.
 */
export function parseEncodedPath(rawPath: string): PathResult {
  if (rawPath.length > MAX_PATH_BYTES * 3) {
    // Percent-encoding makes a byte up to three characters long.
    return fail("path_too_long", `The path is too long (maximum ${MAX_PATH_BYTES} bytes).`);
  }

  const rawSegments = rawPath.split("/");
  const decoded: string[] = [];
  for (const [index, raw] of rawSegments.entries()) {
    try {
      decoded.push(decodeURIComponent(raw));
    } catch {
      return {
        ok: false,
        error: {
          code: "malformed_encoding",
          message: "The path contains invalid percent-encoding.",
          segmentIndex: index,
        },
      };
    }
  }
  return parseSegments(decoded);
}
