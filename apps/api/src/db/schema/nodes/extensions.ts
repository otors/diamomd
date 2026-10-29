import { pgEnum } from "drizzle-orm/pg-core";

/**
 * File types Obsidian accepts (help.obsidian.md → Accepted file formats).
 *
 * "md" is the default: a note, a folder, both, or neither (a node with no text and no
 * children). Every other extension is a file node whose `name` ends with ".<extension>",
 * exactly like Obsidian, where only Markdown links may omit the extension.
 * ".webm" is listed by Obsidian as both audio and video; it is one extension here.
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

export const nodeExtension = pgEnum("node_extension", NODE_EXTENSIONS);
