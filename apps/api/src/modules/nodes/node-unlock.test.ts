import { SECRET_MAX_LENGTH, type AccessMode, type UnlockNodeResponse, type VaultNode } from "@diamomd/shared/vaults";
import type { FastifyBaseLogger } from "fastify";
import { sql } from "drizzle-orm";
import { Writable } from "node:stream";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { GRANT_COOKIE_NAME, MAX_GRANTS_PER_COOKIE, extractGrants, signGrant } from "../access/grants.js";

function stableHeaders(headers: Record<string, unknown>) {
  const copy = { ...headers };
  delete copy.date;
  return copy;
}

async function signUp(app: Awaited<ReturnType<typeof buildApp>>, username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

async function createNode(
  app: Awaited<ReturnType<typeof buildApp>>,
  parentId: string | null,
  name: string,
  isFolder: boolean,
  cookie: string,
) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId, name, isFolder },
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return response.json<VaultNode>();
}

async function setMode(app: Awaited<ReturnType<typeof buildApp>>, nodeId: string, mode: AccessMode, cookie: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access`,
    payload: { mode },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
}

async function setSecret(
  app: Awaited<ReturnType<typeof buildApp>>,
  nodeId: string,
  level: "read" | "write",
  secret: string,
  cookie: string,
) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access/secrets/${level}`,
    payload: { secret },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(204);
}

describe("POST /api/nodes/:nodeId/unlock", () => {
  const logLines: string[] = [];
  const logStream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      logLines.push(chunk.toString());
      done();
    },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ loggerInstance: pino({ level: "trace" }, logStream) as FastifyBaseLogger });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
    logLines.length = 0;
  });

  it("unlocks a private folder with read secret, sets session cookie, grants child access, and blocks write", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const folder = await createNode(app, null, "SecretVault", true, aliceCookie);
    const childNote = await createNode(app, folder.id, "NestedNote", false, aliceCookie);
    await setMode(app, folder.id, "private", aliceCookie);
    await setSecret(app, folder.id, "read", "read-passphrase", aliceCookie);
    await setSecret(app, folder.id, "write", "write-passphrase", aliceCookie);

    const res = await app.inject({
      method: "POST",
      url: `/api/nodes/${childNote.id}/unlock`,
      payload: { secret: "read-passphrase" },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json<UnlockNodeResponse>()).toEqual({ level: "read" });

    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain(`${GRANT_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toMatch(/Max-Age|Expires/i);

    const grantCookie = setCookie.split(";")[0]!;
    // Scope is on governing node (folder), so both folder listing and child note open.
    const listRes = await app.inject({
      method: "GET",
      url: `/api/vaults/${folder.id}/nodes`,
      headers: { cookie: grantCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id)).toEqual([childNote.id]);

    const noteRes = await app.inject({
      method: "GET",
      url: `/api/notes/${childNote.id}`,
      headers: { cookie: grantCookie },
    });
    expect(noteRes.statusCode).toBe(200);

    // Read secret allows reading and a read-only sync-ticket, but does NOT grant write.
    const ticketRes = await app.inject({
      method: "POST",
      url: `/api/notes/${childNote.id}/sync-ticket`,
      headers: { cookie: grantCookie },
    });
    expect(ticketRes.statusCode).toBe(200);

    const createRes = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: folder.id, name: "DeniedChild", isFolder: false },
      headers: { cookie: grantCookie },
    });
    expect(createRes.statusCode).toBe(403);

    // Owner endpoints remain inaccessible with any grant.
    const bobCookie = await signUp(app, "Bob");
    const writeUnlock = await app.inject({
      method: "POST",
      url: `/api/nodes/${folder.id}/unlock`,
      payload: { secret: "write-passphrase" },
    });
    expect(writeUnlock.statusCode).toBe(200);
    expect(writeUnlock.json<UnlockNodeResponse>()).toEqual({ level: "write" });
    const writeGrantCookie = String(writeUnlock.headers["set-cookie"]).split(";")[0]!;

    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/nodes/${folder.id}/access`,
          headers: { cookie: `${bobCookie}; ${writeGrantCookie}` },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/nodes/${folder.id}/access`,
          payload: { mode: "public_write" },
          headers: { cookie: `${bobCookie}; ${writeGrantCookie}` },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("unlocks write on a public_read node and enables sync-ticket, while rejecting read secret", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const note = await createNode(app, null, "PublicRead", false, aliceCookie);
    await setMode(app, note.id, "public_read", aliceCookie);
    await setSecret(app, note.id, "write", "edit-passphrase", aliceCookie);

    const beforeTicket = await app.inject({ method: "POST", url: `/api/notes/${note.id}/sync-ticket` });
    expect(beforeTicket.statusCode).toBe(200);

    const readAttempt = await app.inject({
      method: "POST",
      url: `/api/nodes/${note.id}/unlock`,
      payload: { secret: "edit-passphrase", level: "read" },
    });
    expect(readAttempt.statusCode).toBe(401);
    expect(readAttempt.headers["set-cookie"]).toBeUndefined();

    const unlockRes = await app.inject({
      method: "POST",
      url: `/api/nodes/${note.id}/unlock`,
      payload: { secret: "edit-passphrase" },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(unlockRes.json<UnlockNodeResponse>()).toEqual({ level: "write" });

    const grantCookie = String(unlockRes.headers["set-cookie"]).split(";")[0]!;
    const afterTicket = await app.inject({
      method: "POST",
      url: `/api/notes/${note.id}/sync-ticket`,
      headers: { cookie: grantCookie },
    });
    expect(afterTicket.statusCode).toBe(200);
  });

  it("invalidates an existing grant cookie when the owner rotates or removes the secret", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const note = await createNode(app, null, "RotateNote", false, aliceCookie);
    await setMode(app, note.id, "private", aliceCookie);
    await setSecret(app, note.id, "read", "first-secret", aliceCookie);

    const unlockRes = await app.inject({
      method: "POST",
      url: `/api/nodes/${note.id}/unlock`,
      payload: { secret: "first-secret" },
    });
    const grantCookie = String(unlockRes.headers["set-cookie"]).split(";")[0]!;
    expect(
      (await app.inject({ method: "GET", url: `/api/notes/${note.id}`, headers: { cookie: grantCookie } })).statusCode,
    ).toBe(200);

    await setSecret(app, note.id, "read", "second-secret", aliceCookie);
    expect(
      (await app.inject({ method: "GET", url: `/api/notes/${note.id}`, headers: { cookie: grantCookie } })).statusCode,
    ).toBe(404);

    const secondUnlock = await app.inject({
      method: "POST",
      url: `/api/nodes/${note.id}/unlock`,
      payload: { secret: "second-secret" },
    });
    const secondCookie = String(secondUnlock.headers["set-cookie"]).split(";")[0]!;
    expect(
      (await app.inject({ method: "GET", url: `/api/notes/${note.id}`, headers: { cookie: secondCookie } })).statusCode,
    ).toBe(200);

    await app.inject({
      method: "DELETE",
      url: `/api/nodes/${note.id}/access/secrets/read`,
      headers: { cookie: aliceCookie },
    });
    expect(
      (await app.inject({ method: "GET", url: `/api/notes/${note.id}`, headers: { cookie: secondCookie } })).statusCode,
    ).toBe(404);
  });

  it("accumulates grants in the cookie, replaces same (node, level), and caps at MAX_GRANTS_PER_COOKIE", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const folderA = await createNode(app, null, "FolderA", true, aliceCookie);
    const folderB = await createNode(app, null, "FolderB", true, aliceCookie);
    await setMode(app, folderA.id, "private", aliceCookie);
    await setMode(app, folderB.id, "private", aliceCookie);
    await setSecret(app, folderA.id, "read", "secret-folder-a", aliceCookie);
    await setSecret(app, folderB.id, "read", "secret-folder-b", aliceCookie);

    const resA = await app.inject({
      method: "POST",
      url: `/api/nodes/${folderA.id}/unlock`,
      payload: { secret: "secret-folder-a" },
    });
    const cookieA = String(resA.headers["set-cookie"]).split(";")[0]!;

    const resB = await app.inject({
      method: "POST",
      url: `/api/nodes/${folderB.id}/unlock`,
      payload: { secret: "secret-folder-b" },
      headers: { cookie: cookieA },
    });
    const cookieAB = String(resB.headers["set-cookie"]).split(";")[0]!;
    const rawValue = decodeURIComponent(cookieAB.slice(`${GRANT_COOKIE_NAME}=`.length));
    expect(extractGrants({ cookies: { [GRANT_COOKIE_NAME]: rawValue } }).map((g) => g.nodeId)).toEqual([
      folderA.id,
      folderB.id,
    ]);

    // Pre-fill MAX_GRANTS_PER_COOKIE dummy grants and unlock folderA: oldest should be evicted.
    const fillerTokens = Array.from({ length: MAX_GRANTS_PER_COOKIE }, (_, idx) =>
      signGrant({
        nodeId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        level: "read",
        secretId: "99999999-9999-4999-8999-999999999999",
      }),
    );
    const fullRes = await app.inject({
      method: "POST",
      url: `/api/nodes/${folderA.id}/unlock`,
      payload: { secret: "secret-folder-a" },
      headers: { cookie: `${GRANT_COOKIE_NAME}=${fillerTokens.join(",")}` },
    });
    const cappedValue = decodeURIComponent(
      String(fullRes.headers["set-cookie"]).split(";")[0]!.slice(`${GRANT_COOKIE_NAME}=`.length),
    );
    const extractedCapped = extractGrants({ cookies: { [GRANT_COOKIE_NAME]: cappedValue } });
    expect(extractedCapped).toHaveLength(MAX_GRANTS_PER_COOKIE);
    expect(extractedCapped[0]!.nodeId).toBe("00000000-0000-4000-8000-000000000002");
    expect(extractedCapped[extractedCapped.length - 1]!.nodeId).toBe(folderA.id);
  });

  it("matches missing, no-secret, inapplicable-mode, and wrong-secret responses, argon2 calls, and SQL queries", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const noSecret = await createNode(app, null, "NoSecret", false, aliceCookie);
    await setMode(app, noSecret.id, "private", aliceCookie);

    const publicRead = await createNode(app, null, "PublicRead", false, aliceCookie);
    await setMode(app, publicRead.id, "public_read", aliceCookie);
    await setSecret(app, publicRead.id, "write", "write-secret", aliceCookie);

    const privateNote = await createNode(app, null, "PrivateSecret", false, aliceCookie);
    await setMode(app, privateNote.id, "private", aliceCookie);
    await setSecret(app, privateNote.id, "read", "right-secret", aliceCookie);

    const missingId = "55555555-5555-4555-8555-555555555555";

    const captureQueries = async <T>(fn: () => Promise<T>) => {
      const queries: string[] = [];
      const originalExecute = app.db.execute.bind(app.db);
      const executeSpy = vi.spyOn(app.db, "execute").mockImplementation(((
        query: Parameters<typeof originalExecute>[0],
      ) => {
        queries.push(String(query));
        return originalExecute(query);
      }) as typeof app.db.execute);
      try {
        const result = await fn();
        return { result, queries };
      } finally {
        executeSpy.mockRestore();
      }
    };

    const verifySpy = vi.spyOn(app.password, "verify");

    const cases = [
      { id: missingId, payload: { secret: "abc" } }, // shorter than min length -> counts as wrong secret, not 400
      { id: noSecret.id, payload: { secret: "wrong-secret" } },
      { id: publicRead.id, payload: { secret: "write-secret", level: "read" as const } },
      { id: privateNote.id, payload: { secret: "wrong-secret" } },
    ];

    // Check parity with explicit level (1 verify call) and omitted level (2 verify calls).
    for (const specifyLevel of [false, true]) {
      let baseline: Awaited<ReturnType<typeof app.inject>> | null = null;
      let baselineQueryCount = 0;

      for (const [idx, c] of cases.entries()) {
        verifySpy.mockClear();
        const payload = specifyLevel ? { secret: c.payload.secret, level: c.payload.level ?? "read" } : c.payload;
        if (!specifyLevel && c.id === publicRead.id) continue; // inapplicable level case uses explicit level

        const { result: res, queries } = await captureQueries(() =>
          app.inject({
            method: "POST",
            url: `/api/nodes/${c.id}/unlock`,
            payload,
            remoteAddress: `198.51.100.${idx + (specifyLevel ? 50 : 10)}`,
          }),
        );

        expect(res.statusCode).toBe(401);
        expect(res.headers["set-cookie"]).toBeUndefined();
        expect(res.json()).toEqual({
          error: "INVALID_SECRET",
          message: "The secret is incorrect.",
          remainingAttempts: 9,
        });
        expect(verifySpy).toHaveBeenCalledTimes(specifyLevel ? 1 : 2);

        if (!baseline) {
          baseline = res;
          baselineQueryCount = queries.length;
        } else {
          expect(res.body).toBe(baseline.body);
          expect(stableHeaders(res.headers)).toEqual(stableHeaders(baseline.headers));
          expect(queries).toHaveLength(baselineQueryCount);
        }
      }
    }
    verifySpy.mockRestore();

    // Validation errors (non-UUID nodeId, secret > SECRET_MAX_LENGTH) return 400 before DB or argon2.
    const spyBefore400 = vi.spyOn(app.password, "verify");
    const badId = await app.inject({
      method: "POST",
      url: "/api/nodes/not-a-uuid/unlock",
      payload: { secret: "abcdefg1" },
    });
    const tooLong = await app.inject({
      method: "POST",
      url: `/api/nodes/${missingId}/unlock`,
      payload: { secret: "a".repeat(SECRET_MAX_LENGTH + 1) },
    });
    expect(badId.statusCode).toBe(400);
    expect(tooLong.statusCode).toBe(400);
    expect(spyBefore400).not.toHaveBeenCalled();
    spyBefore400.mockRestore();
  });

  it("never leaks the secret in logs, headers, response body, or validation errors", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const note = await createNode(app, null, "SecretCanary", false, aliceCookie);
    await setMode(app, note.id, "private", aliceCookie);
    const canary = "canary-unlock-Zq9mP2";
    await setSecret(app, note.id, "read", canary, aliceCookie);
    logLines.length = 0;

    const responses = [
      await app.inject({ method: "POST", url: `/api/nodes/${note.id}/unlock`, payload: { secret: `${canary}-wrong` } }),
      await app.inject({ method: "POST", url: `/api/nodes/${note.id}/unlock`, payload: { secret: canary } }),
      await app.inject({
        method: "POST",
        url: `/api/nodes/${note.id}/unlock`,
        payload: { secret: canary.repeat(10) },
      }),
    ];
    expect(responses.map((r) => r.statusCode)).toEqual([401, 200, 400]);
    for (const text of [...responses.map((r) => r.body + JSON.stringify(r.headers)), ...logLines]) {
      expect(text).not.toContain(canary);
    }
  });
});
