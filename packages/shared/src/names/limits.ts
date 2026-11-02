/**
 * Naming limits. They may grow later but must never shrink without breaking existing notes.
 */

/** Per name, in UTF-8 bytes: the common 255-byte filename limit minus ".md" (3 bytes). */
export const MAX_NAME_BYTES = 252;

/** Whole path (names joined with "/"), in UTF-8 bytes: the Linux PATH_MAX. */
export const MAX_PATH_BYTES = 4096;

/** Maximum number of segments in a path. A product choice, not a filesystem limit. */
export const MAX_SEGMENTS = 64;

/**
 * Characters Obsidian cannot link to or the file systems it runs on reject:
 * `# ^ | [ ]` break links, `\ / :` are file system limits, `* " < > ?` are the Windows set.
 * Rejecting all of them keeps every vault exported from Diamo usable on every OS.
 */
export const FORBIDDEN_CHARACTERS = ["\\", "/", ":", "#", "^", "|", "[", "]", "*", '"', "<", ">", "?"] as const;

/** Sequences that are rejected even though each character alone is allowed (Obsidian comment syntax). */
export const FORBIDDEN_SEQUENCES = ["%%"] as const;
