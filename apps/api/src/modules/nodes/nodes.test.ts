import type { NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import type {
  CreateVaultFolderResponse,
  ListVaultNodesResponse,
  OpenVaultResponse,
  RenameNodeResponse,
} from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeContent } from "../../db/schema.js";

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

const openVault = (name: string) => app.inject({ method: "POST", url: "/api/vaults/open", payload: { name } });
const openVaultNote = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/api/vaults/${vaultId}/notes`, payload: { path } });
const createFolder = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/api/vaults/${vaultId}/folders`, payload: { path } });
const listNodes = (vaultId: string) => app.inject({ method: "GET", url: `/api/vaults/${vaultId}/nodes` });
const readNote = (id: string) => app.inject({ method: "GET", url: `/api/notes/${id}` });
const saveText = (id: string, text: string) =>
  app.db
    .insert(nodeContent)
    .values({ nodeId: id, plainText: text })
    .onConflictDoUpdate({ target: nodeContent.nodeId, set: { plainText: text } });
const rename = (nodeId: string, name: string) =>
  app.inject({ method: "PATCH", url: `/api/nodes/${nodeId}`, payload: { name } });
const removeNode = (nodeId: string) => app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}` });

async function openVaultOk(name: string) {
  const response = await openVault(name);
  expect(response.statusCode).toBe(200);
  return response.json<OpenVaultResponse>();
}

async function openVaultNoteOk(vaultId: string, path: string) {
  const response = await openVaultNote(vaultId, path);
  expect(response.statusCode).toBe(200);
  return response.json<OpenNoteResponse>();
}

async function createFolderOk(vaultId: string, path: string) {
  const response = await createFolder(vaultId, path);
  expect(response.statusCode).toBe(200);
  return response.json<CreateVaultFolderResponse>();
}

async function renameOk(nodeId: string, name: string) {
  const response = await rename(nodeId, name);
  expect(response.statusCode).toBe(200);
  return response.json<RenameNodeResponse>();
}

describe("PATCH /nodes/:nodeId", () => {
  it("renames a note, updates vault node listing, and preserves its text", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "Draft");
    await saveText(note.id, "important text");

    const renamed = await renameOk(note.id, "Final Note");

    expect(renamed).toEqual({ id: note.id, name: "final note", displayName: "Final Note" });
    const list = (await listNodes(vault.id)).json<ListVaultNodesResponse>();
    expect(list.nodes).toEqual([
      {
        id: note.id,
        name: "final note",
        displayName: "Final Note",
        extension: "md",
        parentId: vault.id,
        isFolder: false,
      },
    ]);
    expect((await readNote(note.id)).json<NoteResponse>()).toEqual({ id: note.id, text: "important text" });
  });

  it("renames a folder with children and keeps children attached", async () => {
    const vault = await openVaultOk("vault");
    const folder = await createFolderOk(vault.id, "OldFolder");
    const child = await openVaultNoteOk(vault.id, "OldFolder/Child");

    const renamed = await renameOk(folder.id, "NewFolder");

    expect(renamed).toEqual({ id: folder.id, name: "newfolder", displayName: "NewFolder" });
    const list = (await listNodes(vault.id)).json<ListVaultNodesResponse>();
    const byId = new Map(list.nodes.map((n) => [n.id, n]));
    expect(byId.get(folder.id)).toMatchObject({ name: "newfolder", displayName: "NewFolder", isFolder: true });
    expect(byId.get(child.id)?.parentId).toBe(folder.id);
  });

  it("allows changing only the casing of the node's own name", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "Nota");

    const renamed = await renameOk(note.id, "nota");

    expect(renamed).toEqual({ id: note.id, name: "nota", displayName: "nota" });
  });

  it("returns 409 NAME_CONFLICT when a sibling already has the target canonical name", async () => {
    const vault = await openVaultOk("vault");
    const noteA = await openVaultNoteOk(vault.id, "a");
    await openVaultNoteOk(vault.id, "b");

    const exact = await rename(noteA.id, "b");
    expect(exact.statusCode).toBe(409);
    expect(exact.json()).toMatchObject({ error: "NAME_CONFLICT" });

    const caseConflict = await rename(noteA.id, "B");
    expect(caseConflict.statusCode).toBe(409);
    expect(caseConflict.json()).toMatchObject({ error: "NAME_CONFLICT" });
  });

  it("allows the same name in different folders", async () => {
    const vault = await openVaultOk("vault");
    await openVaultNoteOk(vault.id, "folder1/shared");
    const note = await openVaultNoteOk(vault.id, "folder2/other");

    const renamed = await renameOk(note.id, "shared");

    expect(renamed).toEqual({ id: note.id, name: "shared", displayName: "shared" });
  });

  it("returns 404 NODE_NOT_FOUND for a vault root or an unknown nodeId", async () => {
    const vault = await openVaultOk("vault");

    const vaultRename = await rename(vault.id, "renamed-vault");
    expect(vaultRename.statusCode).toBe(404);
    expect(vaultRename.json()).toMatchObject({ error: "NODE_NOT_FOUND" });

    const missing = await rename("00000000-0000-4000-8000-000000000000", "anything");
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
  });

  it.each(["", "a/b", "x.md"])("returns 400 for invalid name %j", async (badName) => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "valid");

    const response = await rename(note.id, badName);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
  });

  it("returns 400 when nodeId is not a uuid", async () => {
    const response = await rename("not-a-uuid", "valid");

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
  });

  it("preserves accents and spaces in displayName and normalizes name to NFC lowercase", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "temp");
    const decomposed = "Cafe\u0301 com Leite";

    const renamed = await renameOk(note.id, decomposed);

    expect(renamed).toEqual({
      id: note.id,
      name: "café com leite",
      displayName: "Café com Leite",
    });
  });
});

describe("DELETE /nodes/:nodeId", () => {
  it("deletes a note, removes it from vault listing, and returns 404 on GET /notes/:id", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "temp");

    const response = await removeNode(note.id);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    expect((await listNodes(vault.id)).json<ListVaultNodesResponse>()).toEqual({ nodes: [] });
    const getRes = await readNote(note.id);
    expect(getRes.statusCode).toBe(404);
    expect(getRes.json()).toMatchObject({ error: "NOTE_NOT_FOUND" });
  });

  it("deletes a folder and all its descendants while keeping the vault and siblings", async () => {
    const vault = await openVaultOk("vault");
    const folder = await createFolderOk(vault.id, "pasta");
    await openVaultNoteOk(vault.id, "pasta/b");
    await openVaultNoteOk(vault.id, "pasta/sub/c");
    const sibling = await openVaultNoteOk(vault.id, "sibling");

    const response = await removeNode(folder.id);

    expect(response.statusCode).toBe(204);
    expect((await listNodes(vault.id)).json<ListVaultNodesResponse>()).toEqual({
      nodes: [
        {
          id: sibling.id,
          name: "sibling",
          displayName: "sibling",
          extension: "md",
          parentId: vault.id,
          isFolder: false,
        },
      ],
    });
  });

  it("cascades deletion to node_content and recreating the same path starts empty", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "todo");
    await saveText(note.id, "secret text");

    expect((await removeNode(note.id)).statusCode).toBe(204);
    expect(await app.db.select().from(nodeContent)).toHaveLength(0);

    const recreated = await openVaultNoteOk(vault.id, "todo");
    expect(recreated.id).not.toBe(note.id);
    expect(recreated).toMatchObject({ created: true, text: "" });
  });

  it("deletes a note that also has children", async () => {
    const vault = await openVaultOk("vault");
    const x = await openVaultNoteOk(vault.id, "x");
    await saveText(x.id, "x text");
    await openVaultNoteOk(vault.id, "x/y");

    expect((await removeNode(x.id)).statusCode).toBe(204);
    expect((await listNodes(vault.id)).json<ListVaultNodesResponse>()).toEqual({ nodes: [] });
  });

  it("returns 404 for a vault root or unknown uuid, and 400 for non-uuid", async () => {
    const vault = await openVaultOk("vault");

    const vaultDelete = await removeNode(vault.id);
    expect(vaultDelete.statusCode).toBe(404);
    expect(vaultDelete.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
    expect((await listNodes(vault.id)).statusCode).toBe(200);

    const missing = await removeNode("00000000-0000-4000-8000-000000000000");
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: "NODE_NOT_FOUND" });

    const badUuid = await removeNode("not-a-uuid");
    expect(badUuid.statusCode).toBe(400);
    expect(badUuid.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
  });

  it("returns 204 on first delete and 404 on second delete", async () => {
    const vault = await openVaultOk("vault");
    const note = await openVaultNoteOk(vault.id, "once");

    expect((await removeNode(note.id)).statusCode).toBe(204);
    const second = await removeNode(note.id);
    expect(second.statusCode).toBe(404);
    expect(second.json()).toMatchObject({ error: "NODE_NOT_FOUND" });
  });

  it("isolates deletion to the target vault", async () => {
    const vault1 = await openVaultOk("vault1");
    const vault2 = await openVaultOk("vault2");
    const note1 = await openVaultNoteOk(vault1.id, "shared");
    const note2 = await openVaultNoteOk(vault2.id, "shared");

    expect((await removeNode(note1.id)).statusCode).toBe(204);
    expect((await listNodes(vault1.id)).json<ListVaultNodesResponse>()).toEqual({ nodes: [] });
    expect((await listNodes(vault2.id)).json<ListVaultNodesResponse>().nodes.map((n) => n.id)).toEqual([note2.id]);
  });
});
