import { describe, expect, it } from "vitest";
import { parseEncodedPath } from "../names/index.js";
import {
  createVaultFolderBodySchema,
  listVaultNodesResponseSchema,
  nodeParamsSchema,
  openVaultBodySchema,
  openVaultNoteBodySchema,
  renameNodeBodySchema,
  vaultNodeSchema,
} from "./index.js";

const SAMPLE_UUID = "11111111-1111-4111-8111-111111111111";
const PARENT_UUID = "22222222-2222-4222-8222-222222222222";

describe("openVaultBodySchema", () => {
  it("accepts a valid single-segment vault name (including percent-encoded)", () => {
    expect(openVaultBodySchema.parse({ name: "my-vault" })).toEqual({ name: "my-vault" });
    expect(openVaultBodySchema.parse({ name: "my%20vault" })).toEqual({ name: "my%20vault" });
    expect(openVaultBodySchema.parse({ name: "caf%C3%A9" })).toEqual({ name: "caf%C3%A9" });
  });

  it("rejects a vault name containing '/'", () => {
    const result = openVaultBodySchema.safeParse({ name: "a/b" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({ params: { reason: "invalid_character" } });
    }

    const encodedSlash = openVaultBodySchema.safeParse({ name: "a%2Fb" });
    expect(encodedSlash.success).toBe(false);
    if (!encodedSlash.success) {
      expect(encodedSlash.error.issues[0]).toMatchObject({ params: { reason: "invalid_character" } });
    }
  });

  it("rejects an empty vault name", () => {
    const result = openVaultBodySchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({ params: { reason: "empty" } });
    }
  });

  it("rejects a vault name ending in '.md'", () => {
    const result = openVaultBodySchema.safeParse({ name: "vault.md" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({ params: { reason: "typed_extension" } });
    }
  });
});

describe("openVaultNoteBodySchema", () => {
  it("accepts a percent-encoded path with accents and spaces and decodes via parseEncodedPath", () => {
    const rawPath = "caf%C3%A9/my%20note";
    expect(openVaultNoteBodySchema.parse({ path: rawPath })).toEqual({ path: rawPath });

    const decoded = parseEncodedPath(rawPath);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.segments.map((s) => s.displayName)).toEqual(["café", "my note"]);
    }
  });

  it("rejects a path containing '..' (plain or percent-encoded)", () => {
    for (const badPath of ["..", "a/../b", "a/%2e%2e"]) {
      const result = openVaultNoteBodySchema.safeParse({ path: badPath });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]).toMatchObject({ params: { reason: "dot_segment" } });
      }
    }
  });
});

describe("vaultNodeSchema", () => {
  it("accepts parentId as null or a uuid and requires isFolder", () => {
    const rootChild = {
      id: SAMPLE_UUID,
      name: "welcome",
      displayName: "Welcome",
      extension: "md" as const,
      parentId: null,
      isFolder: false,
    };
    const nestedChild = {
      id: SAMPLE_UUID,
      name: "roadmap",
      displayName: "Roadmap",
      extension: "md" as const,
      parentId: PARENT_UUID,
      isFolder: true,
    };

    expect(vaultNodeSchema.parse(rootChild)).toEqual(rootChild);
    expect(vaultNodeSchema.parse(nestedChild)).toEqual(nestedChild);
    expect(listVaultNodesResponseSchema.parse({ nodes: [rootChild, nestedChild] })).toEqual({
      nodes: [rootChild, nestedChild],
    });
    expect(
      vaultNodeSchema.safeParse({
        id: SAMPLE_UUID,
        name: "missing-flag",
        displayName: "missing-flag",
        extension: "md",
        parentId: null,
      }).success,
    ).toBe(false);
  });
});

describe("createVaultFolderBodySchema", () => {
  it("accepts valid single or nested percent-encoded folder paths", () => {
    expect(createVaultFolderBodySchema.parse({ path: "projects" })).toEqual({ path: "projects" });
    expect(createVaultFolderBodySchema.parse({ path: "caf%C3%A9/my%20folder" })).toEqual({
      path: "caf%C3%A9/my%20folder",
    });
  });

  it("rejects empty, '..' and 'a//b' folder paths", () => {
    expect(createVaultFolderBodySchema.safeParse({ path: "" }).success).toBe(false);
    expect(createVaultFolderBodySchema.safeParse({ path: ".." }).success).toBe(false);
    expect(createVaultFolderBodySchema.safeParse({ path: "a//b" }).success).toBe(false);
  });
});

describe("renameNodeBodySchema", () => {
  it("accepts valid plain-text names including accents and spaces", () => {
    expect(renameNodeBodySchema.parse({ name: "My Note" })).toEqual({ name: "My Note" });
    expect(renameNodeBodySchema.parse({ name: "café notes" })).toEqual({ name: "café notes" });
  });

  it("rejects names with '/', empty, or ending in '.md'", () => {
    expect(renameNodeBodySchema.safeParse({ name: "a/b" }).success).toBe(false);
    expect(renameNodeBodySchema.safeParse({ name: "" }).success).toBe(false);
    expect(renameNodeBodySchema.safeParse({ name: "note.md" }).success).toBe(false);
  });
});

describe("nodeParamsSchema", () => {
  it("accepts a valid uuid and rejects non-uuid nodeId", () => {
    expect(nodeParamsSchema.parse({ nodeId: SAMPLE_UUID })).toEqual({ nodeId: SAMPLE_UUID });
    expect(nodeParamsSchema.safeParse({ nodeId: "not-a-uuid" }).success).toBe(false);
  });
});
