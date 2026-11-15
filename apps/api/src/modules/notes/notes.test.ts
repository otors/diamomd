import type { InvalidPathError, NoteResponse, OpenNoteResponse } from "@diamomd/shared/notes";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { BODY_LIMIT_BYTES } from "../../config/constants.js";
import { nodes } from "../../db/schema.js";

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

const open = (path: string) => app.inject({ method: "POST", url: "/notes/anonymous/open", payload: { path } });
const read = (id: string) => app.inject({ method: "GET", url: `/notes/${id}` });
const save = (id: string, text: string) => app.inject({ method: "PUT", url: `/notes/${id}/text`, payload: { text } });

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
    await save(first.id, "milk");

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
    const response = await app.inject({ method: "POST", url: "/notes/anonymous/open", payload: {} });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "FST_ERR_VALIDATION" });
  });
});

describe("GET /notes/:id and PUT /notes/:id/text", () => {
  it("saves text and reads it back, last save wins", async () => {
    const { id } = await openOk("list");

    const saved = await save(id, "first");
    expect(saved.statusCode).toBe(204);
    expect(saved.body).toBe("");
    await save(id, "second");

    const response = await read(id);
    expect(response.statusCode).toBe(200);
    expect(response.json<NoteResponse>()).toEqual({ id, text: "second" });
  });

  it("opens, reads and saves a note that has subnotes", async () => {
    await openOk("p/q");

    const parent = await openOk("p");
    expect(parent).toMatchObject({ text: "", created: false });
    expect((await read(parent.id)).json<NoteResponse>().text).toBe("");

    expect((await save(parent.id, "parent text")).statusCode).toBe(204);
    expect((await openOk("p")).text).toBe("parent text");
    expect((await openOk("p/q")).text).toBe("");
  });

  it("returns 404 for an unknown id, without creating anything", async () => {
    const id = "00000000-0000-4000-8000-000000000000";

    expect((await read(id)).statusCode).toBe(404);
    const response = await save(id, "text");
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "NOTE_NOT_FOUND" });
    expect(await allNodes()).toHaveLength(0);
  });

  it("returns 400 for an id that is not a uuid", async () => {
    expect((await read("not-a-uuid")).statusCode).toBe(400);
    expect((await save("not-a-uuid", "text")).statusCode).toBe(400);
  });

  it("rejects a save larger than the body limit with 413", async () => {
    const { id } = await openOk("list");

    const response = await save(id, "x".repeat(BODY_LIMIT_BYTES));

    expect(response.statusCode).toBe(413);
    expect((await read(id)).json<NoteResponse>().text).toBe("");
  });
});
