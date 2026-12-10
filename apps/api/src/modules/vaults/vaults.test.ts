import { MAX_SEGMENTS } from "@diamomd/shared/names";
import type { OpenNoteResponse } from "@diamomd/shared/notes";
import type { CreateVaultFolderResponse, ListVaultNodesResponse, OpenVaultResponse } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeContent, nodes } from "../../db/schema.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE nodes CASCADE`);
});

const open = (name: string) => app.inject({ method: "POST", url: "/api/vaults/open", payload: { name } });
const listNodes = (vaultId: string) => app.inject({ method: "GET", url: `/api/vaults/${vaultId}/nodes` });
const openNote = (path: string) => app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path } });
const openVaultNote = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/api/vaults/${vaultId}/notes`, payload: { path } });
const createVaultFolder = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/api/vaults/${vaultId}/folders`, payload: { path } });
const saveText = (id: string, text: string) =>
  app.db
    .insert(nodeContent)
    .values({ nodeId: id, plainText: text })
    .onConflictDoUpdate({ target: nodeContent.nodeId, set: { plainText: text } });

async function openOk(name: string) {
  const response = await open(name);
  expect(response.statusCode).toBe(200);
  return response.json<OpenVaultResponse>();
}

async function openNoteOk(path: string) {
  const response = await openNote(path);
  expect(response.statusCode).toBe(200);
  return response.json<OpenNoteResponse>();
}

async function listNodesOk(vaultId: string) {
  const response = await listNodes(vaultId);
  expect(response.statusCode).toBe(200);
  return response.json<ListVaultNodesResponse>();
}

async function openVaultNoteOk(vaultId: string, path: string) {
  const response = await openVaultNote(vaultId, path);
  expect(response.statusCode).toBe(200);
  return response.json<OpenNoteResponse>();
}

async function createVaultFolderOk(vaultId: string, path: string) {
  const response = await createVaultFolder(vaultId, path);
  expect(response.statusCode).toBe(200);
  return response.json<CreateVaultFolderResponse>();
}

const allNodes = () => app.db.select().from(nodes);
const allContent = () => app.db.select().from(nodeContent);

describe("POST /vaults/open", () => {
  it("creates a new vault with null parentId and null ownerId, without node_content", async () => {
    const vault = await openOk("my-vault");

    expect(vault).toMatchObject({ displayName: "my-vault", created: true });
    const rows = await allNodes();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: vault.id, ownerId: null, parentId: null, extension: "md", isFolder: true });
    expect(await allContent()).toHaveLength(0);
  });

  it("returns the existing vault with the same id and created = false", async () => {
    const first = await openOk("my-vault");

    const second = await openOk("my-vault");

    expect(second).toEqual({ id: first.id, displayName: "my-vault", created: false });
    expect(await allNodes()).toHaveLength(1);
  });

  it("treats names differing only by case as the same vault and keeps first spelling", async () => {
    const first = await openOk("MyVault");

    const second = await openOk("myvault");

    expect(second).toEqual({ id: first.id, displayName: "MyVault", created: false });
    expect(await allNodes()).toHaveLength(1);
  });

  it("accepts percent-encoded accents and spaces and returns decoded displayName", async () => {
    const vault = await openOk("caf%C3%A9%20notes");

    expect(vault).toMatchObject({ displayName: "café notes", created: true });
    const rows = await allNodes();
    expect(rows[0]).toMatchObject({ id: vault.id, displayName: "café notes", name: "café notes" });
  });

  it.each(["", "a/b", "vault.md"])("rejects invalid vault name %j with 400 and creates nothing", async (name) => {
    const response = await open(name);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
    expect(await allNodes()).toHaveLength(0);
  });
});

describe("GET /vaults/:vaultId/nodes", () => {
  it("returns an empty list for a newly created empty vault", async () => {
    const vault = await openOk("vault");

    expect(await listNodesOk(vault.id)).toEqual({ nodes: [] });
  });

  it("lists all descendants with correct parentIds and excludes the vault itself", async () => {
    const vault = await openOk("vault");
    const noteA = await openNoteOk("vault/a");
    const noteB = await openNoteOk("vault/pasta/b");
    const noteC = await openNoteOk("vault/pasta/sub/c");

    const { nodes: result } = await listNodesOk(vault.id);
    const byName = new Map(result.map((node) => [node.name, node]));

    expect(result).toHaveLength(5);
    expect(byName.has("vault")).toBe(false);
    expect(byName.get("a")).toMatchObject({ id: noteA.id, parentId: vault.id, extension: "md" });
    expect(byName.get("pasta")).toMatchObject({ parentId: vault.id, extension: "md" });
    expect(byName.get("b")).toMatchObject({ id: noteB.id, parentId: byName.get("pasta")?.id, extension: "md" });
    expect(byName.get("sub")).toMatchObject({ parentId: byName.get("pasta")?.id, extension: "md" });
    expect(byName.get("c")).toMatchObject({ id: noteC.id, parentId: byName.get("sub")?.id, extension: "md" });
  });

  it("isolates nodes between different vaults", async () => {
    const vault1 = await openOk("vault1");
    const vault2 = await openOk("vault2");
    await openNoteOk("vault1/only-one");
    await openNoteOk("vault2/only-two");

    const res1 = await listNodesOk(vault1.id);
    const res2 = await listNodesOk(vault2.id);

    expect(res1.nodes.map((n) => n.name)).toEqual(["only-one"]);
    expect(res2.nodes.map((n) => n.name)).toEqual(["only-two"]);
  });

  it("returns 404 VAULT_NOT_FOUND for an unknown uuid", async () => {
    const response = await listNodes("00000000-0000-4000-8000-000000000000");

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "VAULT_NOT_FOUND" });
  });

  it("returns 404 VAULT_NOT_FOUND when the id belongs to a non-root node", async () => {
    await openOk("vault");
    const noteA = await openNoteOk("vault/a");

    const response = await listNodes(noteA.id);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "VAULT_NOT_FOUND" });
  });

  it("returns 400 when vaultId is not a uuid", async () => {
    const response = await listNodes("not-a-uuid");

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
  });

  it("returns nodes in deterministic order across consecutive calls", async () => {
    const vault = await openOk("vault");
    await openNoteOk("vault/z");
    await openNoteOk("vault/pasta/b");
    await openNoteOk("vault/a");
    await openNoteOk("vault/pasta/a");

    const first = await listNodesOk(vault.id);
    const second = await listNodesOk(vault.id);

    expect(first).toEqual(second);
  });
});

describe("POST /vaults/:vaultId/notes", () => {
  it("creates a new note inside an existing vault and lists it under the vault", async () => {
    const vault = await openOk("vault");

    const note = await openVaultNoteOk(vault.id, "welcome");

    expect(note).toMatchObject({ displayPath: ["welcome"], text: "", created: true });
    const { nodes: result } = await listNodesOk(vault.id);
    expect(result).toEqual([
      { id: note.id, name: "welcome", displayName: "welcome", extension: "md", parentId: vault.id, isFolder: false },
    ]);
  });

  it("returns an existing note with the same id and created = false", async () => {
    const vault = await openOk("vault");
    const first = await openVaultNoteOk(vault.id, "welcome");

    const second = await openVaultNoteOk(vault.id, "welcome");

    expect(second).toEqual({ id: first.id, displayPath: ["welcome"], text: "", created: false });
  });

  it("creates multi-folder hierarchies with the vault as ancestor and returns relative displayPath", async () => {
    const vault = await openOk("vault");

    const note = await openVaultNoteOk(vault.id, "pasta/sub/c");

    expect(note).toMatchObject({ displayPath: ["pasta", "sub", "c"], text: "", created: true });
    const { nodes: result } = await listNodesOk(vault.id);
    const byName = new Map(result.map((n) => [n.name, n]));
    expect(result).toHaveLength(3);
    expect(byName.get("pasta")).toMatchObject({ parentId: vault.id, isFolder: true });
    expect(byName.get("sub")).toMatchObject({ parentId: byName.get("pasta")?.id, isFolder: true });
    expect(byName.get("c")).toMatchObject({ id: note.id, parentId: byName.get("sub")?.id, isFolder: false });
  });

  it("returns existing text when reopening a note", async () => {
    const vault = await openOk("vault");
    const created = await openVaultNoteOk(vault.id, "todo");
    await saveText(created.id, "buy milk");

    const reopened = await openVaultNoteOk(vault.id, "todo");

    expect(reopened).toEqual({ id: created.id, displayPath: ["todo"], text: "buy milk", created: false });
  });

  it("accepts percent-encoded accents and spaces and returns decoded displayPath", async () => {
    const vault = await openOk("vault");

    const note = await openVaultNoteOk(vault.id, "Caf%C3%A9/My%20Note");

    expect(note).toMatchObject({ displayPath: ["Café", "My Note"], text: "", created: true });
  });

  it("returns 404 VAULT_NOT_FOUND for unknown or non-root vaultId, and 400 for non-uuid", async () => {
    const vault = await openOk("vault");
    const note = await openVaultNoteOk(vault.id, "child");

    const missing = await openVaultNote("00000000-0000-4000-8000-000000000000", "a");
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: "VAULT_NOT_FOUND" });

    const nonRoot = await openVaultNote(note.id, "a");
    expect(nonRoot.statusCode).toBe(404);
    expect(nonRoot.json()).toMatchObject({ error: "VAULT_NOT_FOUND" });

    const badUuid = await openVaultNote("not-a-uuid", "a");
    expect(badUuid.statusCode).toBe(400);
    expect(badUuid.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
  });

  it.each(["", "a//b", "..", "note.md"])("rejects invalid path %j with 400", async (path) => {
    const vault = await openOk("vault");

    const response = await openVaultNote(vault.id, path);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
    expect(await listNodesOk(vault.id)).toEqual({ nodes: [] });
  });

  it("rejects paths exceeding MAX_SEGMENTS when accounting for the vault level", async () => {
    const vault = await openOk("vault");
    const tooDeep = Array.from({ length: MAX_SEGMENTS }, (_, i) => `s${i}`).join("/");

    const response = await openVaultNote(vault.id, tooDeep);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: "INVALID_PATH", code: "too_many_segments" });
  });

  it("creates distinct notes for the same relative path in different vaults", async () => {
    const vault1 = await openOk("vault1");
    const vault2 = await openOk("vault2");

    const note1 = await openVaultNoteOk(vault1.id, "shared/name");
    const note2 = await openVaultNoteOk(vault2.id, "shared/name");

    expect(note1.id).not.toBe(note2.id);
  });

  it("returns 409 NAME_CONFLICT when opening a path that already exists as a folder", async () => {
    const vault = await openOk("vault");
    await createVaultFolderOk(vault.id, "docs");

    const response = await openVaultNote(vault.id, "docs");

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "NAME_CONFLICT" });
  });

  it("keeps an existing note x as isFolder = false when opening child x/y", async () => {
    const vault = await openOk("vault");
    const noteX = await openVaultNoteOk(vault.id, "x");
    const noteY = await openVaultNoteOk(vault.id, "x/y");

    const { nodes: result } = await listNodesOk(vault.id);
    const byId = new Map(result.map((n) => [n.id, n]));
    expect(byId.get(noteX.id)?.isFolder).toBe(false);
    expect(byId.get(noteY.id)).toMatchObject({ parentId: noteX.id, isFolder: false });
  });
});

describe("POST /vaults/:vaultId/folders", () => {
  it("creates an empty folder and lists it in GET /vaults/:vaultId/nodes with isFolder = true", async () => {
    const vault = await openOk("vault");

    const folder = await createVaultFolderOk(vault.id, "empty");

    expect(folder).toMatchObject({ displayPath: ["empty"], created: true });
    expect(await listNodesOk(vault.id)).toEqual({
      nodes: [
        { id: folder.id, name: "empty", displayName: "empty", extension: "md", parentId: vault.id, isFolder: true },
      ],
    });
  });

  it("creates nested folder hierarchies with isFolder = true on every level", async () => {
    const vault = await openOk("vault");

    const folder = await createVaultFolderOk(vault.id, "a/b/c");

    expect(folder).toMatchObject({ displayPath: ["a", "b", "c"], created: true });
    const { nodes: result } = await listNodesOk(vault.id);
    expect(result).toHaveLength(3);
    expect(result.every((n) => n.isFolder)).toBe(true);
  });

  it("reopens an existing folder with the same id and created = false", async () => {
    const vault = await openOk("vault");
    const first = await createVaultFolderOk(vault.id, "projects");

    const second = await createVaultFolderOk(vault.id, "projects");

    expect(second).toEqual({ id: first.id, displayPath: ["projects"], created: false });
  });

  it("returns 409 NAME_CONFLICT when creating a folder over an existing note", async () => {
    const vault = await openOk("vault");
    await openVaultNoteOk(vault.id, "readme");

    const response = await createVaultFolder(vault.id, "readme");

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "NAME_CONFLICT" });
  });
});
