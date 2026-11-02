/**
 * File types Obsidian accepts (help.obsidian.md → Accepted file formats).
 *
 * "md" is the default node type: a note, a folder, both, or neither. Every other extension is
 * a file node whose name ends with ".<extension>". `.webm` is listed by Obsidian as both audio
 * and video; it is one extension here.
 *
 * Single source of truth: the database enum (`pgEnum("node_extension", NODE_EXTENSIONS)`) and
 * the "typed extension" validation rule should both import this list.
 */
export const NODE_EXTENSIONS = [
  "md",
  "base",
  "canvas",
  "avif",
  "bmp",
  "gif",
  "jpeg",
  "jpg",
  "png",
  "svg",
  "webp",
  "flac",
  "m4a",
  "mp3",
  "ogg",
  "wav",
  "webm",
  "3gp",
  "mkv",
  "mov",
  "mp4",
  "ogv",
  "pdf",
] as const;

export type NodeExtension = (typeof NODE_EXTENSIONS)[number];

const EXTENSION_SET: ReadonlySet<string> = new Set(NODE_EXTENSIONS);

export function isNodeExtension(value: string): value is NodeExtension {
  return EXTENSION_SET.has(value);
}
