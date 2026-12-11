import type { InvalidPathError, NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import type { VaultNode } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeContent, nodeSecrets, nodes } from "../../db/schema.js";
import { GRANT_COOKIE_NAME, signGrant } from "../access/grants.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

const open = (path: string) => app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path } });
const read = (id: string, cookie?: string) =>
  app.inject({ method: "GET", url: `/api/notes/${id}`, headers: cookie ? { cookie } : {} });

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  const cookie = String(response.headers["set-cookie"]).split(";")[0]!;
  return { id: response.json<{ user: { id: string } }>().user.id, cookie };
}

async function createOwnedNode(parentId: string | null, name: string, isFolder: boolean, cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId, name, isFolder },
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>().id;
}

function stableHeaders(headers: Record<string, unknown>) {
  const copy = { ...headers };
  delete copy.date;
  return copy;
}
const saveText = (id: string, text: string) =>
  app.db
    .insert(nodeContent)
    .values({ nodeId: id, plainText: text })
    .onConflictDoUpdate({ target: nodeContent.nodeId, set: { plainText: text } });

async function openOk(path: string) {
  const response = await open(path);
  expect(response.statusCode).toBe(200);
  return response.json<OpenNoteResponse>();
}

const allNodes = () => app.db.select().from(nodes);

describe("POST /notes/anonymous/open", () => {
  it("creates a missing note with empty text", async () => {
    const note = await openOk("list");

    expect(note).toMatchObject({ displayPath: ["list"], text: "", created: true });
    const rows = await allNodes();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: note.id, ownerId: null, parentId: null, extension: "md" });
  });

  it("returns an existing note with its id and text", async () => {
    const first = await openOk("list");
    await saveText(first.id, "milk");

    const second = await openOk("list");

    expect(second).toEqual({ id: first.id, displayPath: ["list"], text: "milk", created: false });
    expect(await allNodes()).toHaveLength(1);
  });

  it("creates every missing parent, and reuses existing ones", async () => {
    const z = await openOk("x/y/z");

    const rows = await allNodes();
    const byName = new Map(rows.map((row) => [row.name, row]));
    expect(rows).toHaveLength(3);
    expect(byName.get("x")?.parentId).toBeNull();
    expect(byName.get("y")?.parentId).toBe(byName.get("x")?.id);
    expect(byName.get("z")?.parentId).toBe(byName.get("y")?.id);
    expect(z).toMatchObject({ id: byName.get("z")?.id, displayPath: ["x", "y", "z"], created: true });

    const w = await openOk("x/y/w");

    expect(w.created).toBe(true);
    expect(await allNodes()).toHaveLength(4);
    const [wRow] = (await allNodes()).filter((row) => row.id === w.id);
    expect(wRow?.parentId).toBe(byName.get("y")?.id);
  });

  it("creates a path once when it is opened many times at the same moment", async () => {
    const responses = await Promise.all(Array.from({ length: 10 }, () => open("a/b/c")));

    expect(responses.map((r) => r.statusCode)).toEqual(Array(10).fill(200));
    const notes = responses.map((r) => r.json<OpenNoteResponse>());
    expect(new Set(notes.map((n) => n.id)).size).toBe(1);
    expect(notes.filter((n) => n.created)).toHaveLength(1);
    expect(await allNodes()).toHaveLength(3);
  });

  it("matches names case- and normalization-insensitively and keeps the first spelling", async () => {
    const first = await openOk("Shopping/caf%C3%A9");

    const second = await openOk("shopping/CAFE%CC%81");

    expect(second).toMatchObject({ id: first.id, displayPath: ["Shopping", "café"], created: false });
    expect(await allNodes()).toHaveLength(2);
  });

  it.each([
    ["a/%2E%2E", "dot_segment", 1],
    ["a%2Fb", "invalid_character", 0],
    ["photo.png", "typed_extension", 0],
    ["a//b", "empty", 1],
    ["%ZZ", "malformed_encoding", 0],
  ])("rejects %j with %s at segment %i and creates nothing", async (path, code, segmentIndex) => {
    const response = await open(path);

    expect(response.statusCode).toBe(400);
    const body = response.json<InvalidPathError>();
    expect(body).toMatchObject({ error: "INVALID_PATH", code, segmentIndex });
    expect(body.message).not.toBe("");
    expect(await allNodes()).toHaveLength(0);
  });

  it("rejects a body without a path", async () => {
    const response = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: {} });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "FST_ERR_VALIDATION" });
  });
});

describe("GET /notes/:id", () => {
  it("reads a note's saved text", async () => {
    const { id } = await openOk("list");
    await saveText(id, "saved");

    const response = await read(id);

    expect(response.statusCode).toBe(200);
    expect(response.json<NoteResponse>()).toEqual({ id, text: "saved" });
  });

  it("opens and reads a note that has subnotes", async () => {
    await openOk("p/q");

    const parent = await openOk("p");
    expect(parent).toMatchObject({ text: "", created: false });
    expect((await read(parent.id)).json<NoteResponse>().text).toBe("");

    await saveText(parent.id, "parent text");
    expect((await openOk("p")).text).toBe("parent text");
    expect((await openOk("p/q")).text).toBe("");
  });

  it("returns 404 for an unknown id, without creating anything", async () => {
    const response = await read("00000000-0000-4000-8000-000000000000");

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "NOTE_NOT_FOUND" });
    expect(await allNodes()).toHaveLength(0);
  });

  it("returns 400 for an id that is not a uuid", async () => {
    expect((await read("not-a-uuid")).statusCode).toBe(400);
  });

  it("matches missing and hidden notes in status, body, and headers (private, with secret, and inherited)", async () => {
    const alice = await signUp("Alice");
    await signUp("Bob");
    const carol = await signUp("Carol");

    const treasure = await createOwnedNode(null, "Work", true, alice.cookie);
    const privateNote = await createOwnedNode(treasure, "PrivateNote", false, alice.cookie);
    const secretNote = await createOwnedNode(treasure, "SecretNote", false, alice.cookie);
    const privateFolder = await createOwnedNode(treasure, "SecretFolder", true, alice.cookie);
    const inheritedNote = await createOwnedNode(privateFolder, "DeepNote", false, alice.cookie);

    await saveText(privateNote, "private content");
    await saveText(secretNote, "secret content");
    await saveText(inheritedNote, "inherited content");

    for (const nodeId of [privateNote, secretNote, privateFolder]) {
      const modeRes = await app.inject({
        method: "PUT",
        url: `/api/nodes/${nodeId}/access`,
        payload: { mode: "private" },
        headers: { cookie: alice.cookie },
      });
      expect(modeRes.statusCode).toBe(200);
    }

    const allowRes = await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote}/access/allowlists/read/Bob`,
      headers: { cookie: alice.cookie },
    });
    expect(allowRes.statusCode).toBe(204);

    const secretRes = await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretNote}/access/secrets/read`,
      payload: { secret: "open-sesame-123" },
      headers: { cookie: alice.cookie },
    });
    expect(secretRes.statusCode).toBe(204);

    const missingId = "00000000-0000-4000-8000-000000000000";
    const invalidGrantCookie = `${GRANT_COOKIE_NAME}=tampered.token`;
    const staleGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretNote,
      level: "read",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherNodeGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: missingId,
      level: "read",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const cookie of [undefined, carol.cookie, invalidGrantCookie, staleGrantCookie, otherNodeGrantCookie]) {
      const missing = await read(missingId, cookie);
      expect(missing.statusCode).toBe(404);
      expect(missing.headers["content-length"]).toBeDefined();

      for (const hiddenId of [privateNote, secretNote, inheritedNote]) {
        const hidden = await read(hiddenId, cookie);
        expect(hidden.statusCode).toBe(missing.statusCode);
        expect(hidden.body).toBe(missing.body);
        expect(stableHeaders(hidden.headers)).toEqual(stableHeaders(missing.headers));
        expect(hidden.headers["cache-control"]).toBe(missing.headers["cache-control"]);
      }
    }

    // A valid grant cookie unlocks secretNote and notes inside a folder with a secret.
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder}/access/secrets/read`,
      payload: { secret: "folder-secret-123" },
      headers: { cookie: alice.cookie },
    });
    const secretRows = await app.db.select().from(nodeSecrets);
    const noteSecretRow = secretRows.find((r) => r.nodeId === secretNote)!;
    const folderSecretRow = secretRows.find((r) => r.nodeId === privateFolder)!;
    const noteGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretNote,
      level: "read",
      secretId: noteSecretRow.secretId,
    })}`;
    const folderGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: privateFolder,
      level: "read",
      secretId: folderSecretRow.secretId,
    })}`;

    expect((await read(secretNote, noteGrantCookie)).json<NoteResponse>()).toEqual({
      id: secretNote,
      text: "secret content",
    });
    expect((await read(inheritedNote, folderGrantCookie)).json<NoteResponse>()).toEqual({
      id: inheritedNote,
      text: "inherited content",
    });

    // Owner and allowlist reader still read normally.
    expect((await read(privateNote, alice.cookie)).json<NoteResponse>()).toEqual({
      id: privateNote,
      text: "private content",
    });
    expect(
      (
        await read(
          privateNote,
          (
            await app.inject({
              method: "POST",
              url: "/api/auth/sign-in/email",
              payload: { email: "bob@example.com", password: "abcdefg1" },
            })
          ).headers["set-cookie"]!.toString().split(";")[0]!,
        )
      ).json<NoteResponse>(),
    ).toEqual({
      id: privateNote,
      text: "private content",
    });
    expect((await read(secretNote, alice.cookie)).json<NoteResponse>()).toEqual({
      id: secretNote,
      text: "secret content",
    });
    expect((await read(inheritedNote, alice.cookie)).json<NoteResponse>()).toEqual({
      id: inheritedNote,
      text: "inherited content",
    });
  });
});
