import type { NoteNotFoundError, OpenNoteResponse, SyncTicketResponse } from "@diamomd/shared/notes";
import type { VaultNode } from "@diamomd/shared/vaults";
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
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

const requestTicket = (id: string, cookie?: string) =>
  app.inject({ method: "POST", url: `/api/notes/${id}/sync-ticket`, headers: cookie ? { cookie } : {} });

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

async function createOwnedNode(parentId: string | null, name: string, isFolder: boolean, cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId, name, isFolder },
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>();
}

function stableHeaders(headers: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "date"));
}

async function openNote(path: string) {
  const response = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path } });
  return response.json<OpenNoteResponse>();
}

describe("POST /notes/:id/sync-ticket", () => {
  it("issues a short-lived ticket for an existing note", async () => {
    const note = await openNote("list");
    const before = Date.now();

    const response = await requestTicket(note.id);

    expect(response.statusCode).toBe(200);
    const body = response.json<SyncTicketResponse>();
    expect(body.ticket).toMatch(/^[\w-]{43}$/);
    const expiresAt = Date.parse(body.expiresAt);
    expect(expiresAt).toBeGreaterThan(before);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 30_000);
  });

  it("issues a new ticket on every request", async () => {
    const note = await openNote("list");

    const [first, second] = await Promise.all([requestTicket(note.id), requestTicket(note.id)]);

    expect(first!.json<SyncTicketResponse>().ticket).not.toBe(second!.json<SyncTicketResponse>().ticket);
  });

  it("answers 404 for a note that does not exist", async () => {
    const response = await requestTicket("33333333-3333-4333-8333-333333333333");

    expect(response.statusCode).toBe(404);
    expect(response.json<NoteNotFoundError>()).toEqual({
      error: "NOTE_NOT_FOUND",
      message: "No note has this id.",
    });
  });

  it("answers 400 for an id that is not a UUID", async () => {
    const response = await requestTicket("not-a-uuid");

    expect(response.statusCode).toBe(400);
  });

  it("matches missing and hidden notes in status, body, and headers (private, with secret, and inherited)", async () => {
    const aliceCookie = await signUp("Alice");
    await signUp("Bob");
    const bobCookie = await (async () => {
      const login = await app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        payload: { email: "bob@example.com", password: "abcdefg1" },
      });
      return String(login.headers["set-cookie"]).split(";")[0]!;
    })();
    const carolCookie = await signUp("Carol");

    const privateNote = await createOwnedNode(null, "Private", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateNote.id}/access/allowlists/write/Bob`,
      headers: { cookie: aliceCookie },
    });

    const secretNote = await createOwnedNode(null, "WithSecret", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretNote.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretNote.id}/access/secrets/write`,
      payload: { secret: "top-secret-passphrase" },
      headers: { cookie: aliceCookie },
    });

    const privateFolder = await createOwnedNode(null, "HiddenFolder", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    const inheritedNote = await createOwnedNode(privateFolder.id, "Nested", false, aliceCookie);

    const missingId = "33333333-3333-4333-8333-333333333333";
    for (const cookie of [undefined, carolCookie]) {
      const missingRes = await requestTicket(missingId, cookie);
      expect(missingRes.statusCode).toBe(404);

      for (const hiddenId of [privateNote.id, secretNote.id, inheritedNote.id]) {
        const hiddenRes = await requestTicket(hiddenId, cookie);
        expect(hiddenRes.statusCode).toBe(missingRes.statusCode);
        expect(hiddenRes.body).toBe(missingRes.body);
        expect(hiddenRes.headers["content-length"]).toBe(missingRes.headers["content-length"]);
        expect(hiddenRes.headers["cache-control"]).toBe(missingRes.headers["cache-control"]);
        expect(stableHeaders(hiddenRes.headers)).toEqual(stableHeaders(missingRes.headers));
      }
    }

    // Owner and write allowlist still obtain tickets.
    expect((await requestTicket(privateNote.id, aliceCookie)).statusCode).toBe(200);
    expect((await requestTicket(privateNote.id, bobCookie)).statusCode).toBe(200);
  });
});
