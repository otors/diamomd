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

const openVault = (name: string) => app.inject({ method: "POST", url: "/vaults/open", payload: { name } });
const openVaultNote = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/vaults/${vaultId}/notes`, payload: { path } });
const createFolder = (vaultId: string, path: string) =>
  app.inject({ method: "POST", url: `/vaults/${vaultId}/folders`, payload: { path } });
const listNodes = (vaultId: string) => app.inject({ method: "GET", url: `/vaults/${vaultId}/nodes` });
const readNote = (id: string) => app.inject({ method: "GET", url: `/notes/${id}` });
const saveNote = (id: string, text: string) =>
  app.inject({ method: "PUT", url: `/notes/${id}/text`, payload: { text } });
const rename = (nodeId: string, name: string) =>
  app.inject({ method: "PATCH", url: `/nodes/${nodeId}`, payload: { name } });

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
    expect((await saveNote(note.id, "important text")).statusCode).toBe(204);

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
