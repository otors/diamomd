import { describe, expect, it } from "vitest";
import {
  FORBIDDEN_CHARACTERS,
  FORBIDDEN_SEQUENCES,
  MAX_NAME_BYTES,
  MAX_PATH_BYTES,
  MAX_SEGMENTS,
  NODE_EXTENSIONS,
  canonicalize,
  nameSchema,
  parseEncodedPath,
  parsePath,
  pathSchema,
  validateName,
  type NameErrorCode,
} from "./index.js";

/** Asserts a name is rejected with exactly this code. */
function expectName(input: string, code: NameErrorCode) {
  const result = validateName(input);
  expect(result.ok, `"${input}" should be rejected`).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

function expectPath(result: ReturnType<typeof parsePath>, code: NameErrorCode, segmentIndex?: number) {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error.code).toBe(code);
    if (segmentIndex !== undefined) expect(result.error.segmentIndex).toBe(segmentIndex);
  }
}

describe("validateName: valid names", () => {
  it.each([
    "Notes",
    "my note",
    "a-b_c",
    "café",
    "日本語のノート",
    "😀 launch plan",
    "v1.2 notes",
    "100% done", // a single % is fine, only "%%" is not
    "foo.txt", // not an Obsidian format, so just part of the name
    "png", // an extension without the dot is a normal name
    "a",
    "Hello, world! (draft) {v2} @home & 'quotes' + more ~ = $5",
    "2023-01-12 at John Smith",
  ])("accepts %j", (input) => {
    expect(validateName(input).ok).toBe(true);
  });
});

describe("validateName: canonical name and display name", () => {
  it("keeps the typed casing in displayName and lowercases name", () => {
    expect(validateName("Something Else")).toEqual({
      ok: true,
      displayName: "Something Else",
      name: "something else",
    });
  });

  it("treats names that differ only by case as the same canonical name", () => {
    const a = validateName("Notes");
    const b = validateName("notes");
    const c = validateName("NOTES");
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (a.ok && b.ok && c.ok) expect(new Set([a.name, b.name, c.name]).size).toBe(1);
  });

  it("normalizes both forms to NFC, so macOS (NFD) and Linux (NFC) names are the same", () => {
    const nfd = "café"; // e + combining acute
    const nfc = "café";
    const fromNfd = validateName(nfd);
    const fromNfc = validateName(nfc);
    expect(fromNfd).toEqual(fromNfc);
    if (fromNfd.ok) expect(fromNfd.displayName).toBe(nfc);
  });

  it("lowercases accented capitals", () => {
    const result = validateName("ÉCOLE");
    expect(result.ok && result.name).toBe("école");
    expect(result.ok && result.displayName).toBe("ÉCOLE");
  });

  it("is idempotent: validating the output again gives the same result", () => {
    for (const input of ["Notes", "café", "ÉCOLE", "İstanbul", "😀 Plan"]) {
      const first = validateName(input);
      expect(first.ok).toBe(true);
      if (first.ok) {
        const second = validateName(first.displayName);
        expect(second).toEqual(first);
        expect(canonicalize(first.name)).toBe(first.name);
      }
    }
  });
});

describe("validateName: invalid names", () => {
  it("rejects the empty name", () => expectName("", "empty"));

  it.each([".", ".."])("rejects the dot segment %j", (input) => expectName(input, "dot_segment"));

  // Literal lists on purpose: if a rule is deleted from limits.ts, its test must fail, not vanish.
  it.each(["\\", "/", ":", "#", "^", "|", "[", "]", "*", '"', "<", ">", "?"])(
    "rejects the forbidden character %j anywhere in the name",
    (character) => {
      expectName(`a${character}b`, "invalid_character");
      expectName(`${character}ab`, "invalid_character");
      expectName(`ab${character}`, "invalid_character");
    },
  );

  it("exports exactly the forbidden characters and sequences these tests pin", () => {
    expect([...FORBIDDEN_CHARACTERS].sort()).toEqual(
      ["\\", "/", ":", "#", "^", "|", "[", "]", "*", '"', "<", ">", "?"].sort(),
    );
    expect([...FORBIDDEN_SEQUENCES]).toEqual(["%%"]);
  });

  it("rejects the sequence %% but allows a single %", () => {
    expectName("a%%b", "invalid_character");
    expectName("%%", "invalid_character");
    expect(validateName("a%b").ok).toBe(true);
  });

  it.each(["a\u0000b", "a\tb", "a\nb", "a\rb", "a\u007Fb", "a\u0085b"])("rejects control characters in %j", (input) => {
    expectName(input, "invalid_character");
  });

  it("rejects unpaired surrogates (not valid Unicode text)", () => {
    expectName("a\uD800b", "invalid_character");
    expectName("a\uDC00b", "invalid_character");
  });

  it.each([" a", "a ", " a ", " a", "a ", "a "])("rejects surrounding whitespace in %j", (input) => {
    expectName(input, "surrounding_whitespace");
  });

  it("rejects whitespace-only names", () => {
    expectName(" ", "surrounding_whitespace");
    expectName("   ", "surrounding_whitespace");
  });

  it("rejects leading dots (hidden names such as .obsidian)", () => {
    expectName(".obsidian", "leading_dot");
    expectName("...x", "leading_dot");
  });

  it("rejects trailing dots", () => {
    expectName("a.", "trailing_dot");
    expectName("a..", "trailing_dot");
  });

  it("allows dots in the middle", () => {
    expect(validateName("a.b").ok).toBe(true);
    expect(validateName("a..b").ok).toBe(true);
  });
});

/** Obsidian's accepted file formats (help.obsidian.md → Accepted file formats), written out on purpose. */
const OBSIDIAN_EXTENSIONS = [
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
];

describe("validateName: typed extensions", () => {
  it("covers exactly the formats Obsidian accepts", () => {
    expect([...NODE_EXTENSIONS].sort()).toEqual([...OBSIDIAN_EXTENSIONS].sort());
  });

  it.each(OBSIDIAN_EXTENSIONS)("rejects a name ending in .%s", (extension) => {
    expectName(`photo.${extension}`, "typed_extension");
  });

  it("is case-insensitive", () => {
    expectName("Photo.PNG", "typed_extension");
    expectName("Notes.Md", "typed_extension");
  });

  it("only looks at the last dot", () => {
    expectName("archive.tar.png", "typed_extension");
    expect(validateName("notes.png.backup").ok).toBe(true);
    expect(validateName("notes.mdx").ok).toBe(true);
    expect(validateName("notes.docx").ok).toBe(true);
  });
});

describe("validateName: length limit", () => {
  it("accepts exactly the maximum and rejects one byte more", () => {
    expect(validateName("a".repeat(MAX_NAME_BYTES)).ok).toBe(true);
    expectName("a".repeat(MAX_NAME_BYTES + 1), "too_long");
  });

  it("counts UTF-8 bytes, not characters", () => {
    const emoji = "😀"; // 4 bytes
    expect(validateName(emoji.repeat(MAX_NAME_BYTES / 4)).ok).toBe(true);
    expectName(emoji.repeat(MAX_NAME_BYTES / 4 + 1), "too_long");
    expect(validateName("é".repeat(MAX_NAME_BYTES / 2)).ok).toBe(true); // 2 bytes each
    expectName("é".repeat(MAX_NAME_BYTES / 2 + 1), "too_long");
  });

  it("checks the canonical form too, because lowercasing can make a name longer", () => {
    // "İ" is 2 bytes, but lowercases to "i" + U+0307 (3 bytes).
    const input = "İ".repeat(MAX_NAME_BYTES / 2);
    expect(new TextEncoder().encode(input).length).toBe(MAX_NAME_BYTES);
    expectName(input, "too_long");
  });

  it("rejects very long input without heavy processing", () => {
    expectName("a".repeat(1_000_000), "too_long");
  });
});

describe("parsePath (typed or already-decoded paths)", () => {
  it("accepts a normal path and returns both forms for every segment", () => {
    const result = parsePath("Projects/Diamo/Todo List");
    expect(result).toEqual({
      ok: true,
      segments: [
        { displayName: "Projects", name: "projects" },
        { displayName: "Diamo", name: "diamo" },
        { displayName: "Todo List", name: "todo list" },
      ],
    });
  });

  it("accepts a single segment", () => {
    expect(parsePath("notes").ok).toBe(true);
  });

  it("rejects empty segments: empty path, double slash, trailing and leading slash", () => {
    expectPath(parsePath(""), "empty", 0);
    expectPath(parsePath("a//b"), "empty", 1);
    expectPath(parsePath("a/"), "empty", 1);
    expectPath(parsePath("/a"), "empty", 0);
    expectPath(parsePath("/"), "empty", 0);
  });

  it("rejects . and .. segments anywhere", () => {
    expectPath(parsePath("."), "dot_segment", 0);
    expectPath(parsePath("a/./b"), "dot_segment", 1);
    expectPath(parsePath("a/b/.."), "dot_segment", 2);
    expectPath(parsePath("../a"), "dot_segment", 0);
  });

  it("reports the first failing segment", () => {
    expectPath(parsePath("ok/bad:name/also?bad"), "invalid_character", 1);
  });

  it("allows the maximum number of segments and rejects one more", () => {
    expect(parsePath(Array(MAX_SEGMENTS).fill("a").join("/")).ok).toBe(true);
    expectPath(
      parsePath(
        Array(MAX_SEGMENTS + 1)
          .fill("a")
          .join("/"),
      ),
      "too_many_segments",
    );
  });

  it("rejects a path longer than the total limit even when every segment is valid", () => {
    const segment = "a".repeat(250);
    const count = Math.floor(MAX_PATH_BYTES / 251) + 1; // 17 segments, under MAX_SEGMENTS
    expect(count).toBeLessThan(MAX_SEGMENTS);
    expectPath(parsePath(Array(count).fill(segment).join("/")), "path_too_long");
  });

  it("rejects huge input quickly", () => {
    expectPath(parsePath("a/".repeat(1_000_000)), "path_too_long");
  });
});

describe("parseEncodedPath (percent-encoded URL paths)", () => {
  it("decodes each segment once", () => {
    const result = parseEncodedPath("caf%C3%A9/hello%20world");
    expect(result).toEqual({
      ok: true,
      segments: [
        { displayName: "café", name: "café" },
        { displayName: "hello world", name: "hello world" },
      ],
    });
  });

  it("treats + as a plus sign, not a space", () => {
    const result = parseEncodedPath("a+b");
    expect(result.ok && result.segments[0]?.displayName).toBe("a+b");
  });

  it("rejects encoded dot segments", () => {
    expectPath(parseEncodedPath("%2e%2e"), "dot_segment", 0);
    expectPath(parseEncodedPath("a/%2E%2E/b"), "dot_segment", 1);
    expectPath(parseEncodedPath("%2e"), "dot_segment", 0);
  });

  it("keeps an encoded slash inside its segment and rejects it", () => {
    expectPath(parseEncodedPath("a%2Fb"), "invalid_character", 0);
    expectPath(parseEncodedPath("a%2fb"), "invalid_character", 0);
  });

  it("rejects other encoded forbidden characters and control characters", () => {
    expectPath(parseEncodedPath("a%3Ab"), "invalid_character", 0); // :
    expectPath(parseEncodedPath("a%23b"), "invalid_character", 0); // #
    expectPath(parseEncodedPath("a%00b"), "invalid_character", 0); // NUL
    expectPath(parseEncodedPath("a%0Ab"), "invalid_character", 0); // newline
    expectPath(parseEncodedPath("a%5Cb"), "invalid_character", 0); // backslash
  });

  it("does not decode twice: %252e%252e is the literal text %2e%2e", () => {
    const result = parseEncodedPath("%252e%252e");
    expect(result.ok && result.segments[0]?.displayName).toBe("%2e%2e");
  });

  it("rejects malformed percent-encoding", () => {
    expectPath(parseEncodedPath("a/%E0%A4%A"), "malformed_encoding", 1);
    expectPath(parseEncodedPath("%"), "malformed_encoding", 0);
    expectPath(parseEncodedPath("%ZZ"), "malformed_encoding", 0);
    expectPath(parseEncodedPath("%C3"), "malformed_encoding", 0); // truncated UTF-8
  });

  it("rejects empty segments the same way as parsePath", () => {
    expectPath(parseEncodedPath("a//b"), "empty", 1);
    expectPath(parseEncodedPath("a/"), "empty", 1);
    expectPath(parseEncodedPath(""), "empty", 0);
  });

  it("applies surrounding-whitespace and extension rules after decoding", () => {
    expectPath(parseEncodedPath("%20a"), "surrounding_whitespace", 0);
    expectPath(parseEncodedPath("photo%2Epng"), "typed_extension", 0);
  });

  it("rejects absurdly long input quickly", () => {
    expectPath(parseEncodedPath("a/".repeat(1_000_000)), "path_too_long");
  });
});

describe("zod schemas", () => {
  it("nameSchema returns the input untouched when valid", () => {
    expect(nameSchema.parse("My Note")).toBe("My Note");
  });

  it("nameSchema reports the specific reason and a readable message", () => {
    const result = nameSchema.safeParse("a:b");
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues[0];
      expect(issue?.message).toBe('The name cannot contain ":".');
      expect((issue as { params?: { reason?: string } } | undefined)?.params?.reason).toBe("invalid_character");
    }
  });

  it.each([
    ["", "empty"],
    ["..", "dot_segment"],
    ["photo.png", "typed_extension"],
    [".hidden", "leading_dot"],
  ])("nameSchema rejects %j with reason %s", (input, reason) => {
    const result = nameSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect((result.error.issues[0] as { params?: { reason?: string } } | undefined)?.params?.reason).toBe(reason);
    }
  });

  it("pathSchema validates every segment and reports which one failed", () => {
    expect(pathSchema.safeParse("a/b/c").success).toBe(true);

    const result = pathSchema.safeParse("a/b?/c");
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues[0] as { params?: { reason?: string; segmentIndex?: number } } | undefined;
      expect(issue?.params).toEqual({ reason: "invalid_character", segmentIndex: 1 });
    }
  });

  it("pathSchema rejects a trailing slash", () => {
    expect(pathSchema.safeParse("a/").success).toBe(false);
  });
});
