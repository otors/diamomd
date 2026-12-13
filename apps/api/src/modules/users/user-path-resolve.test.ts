import {
  RESOLVE_MAX_REQUESTS_PER_IP,
  RESOLVE_WINDOW_MS_PER_IP,
  type AccessMode,
  type ResolvePathResponse,
  type UnlockNodeResponse,
  type VaultNode,
} from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { GRANT_COOKIE_NAME, signGrant } from "../access/grants.js";
import { ResolveLimiter } from "../access/resolve-limiter.js";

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

describe("GET /api/users/:username/treasures/:treasure/resolve and path unlock", () => {
  let fakeResolveNow = 1_000_000;
  const resolveLimiter = new ResolveLimiter({ now: () => fakeResolveNow });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ trustProxy: 1, resolveLimiter });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
    fakeResolveNow += RESOLVE_WINDOW_MS_PER_IP + 1;
  });

  const captureQueries = async <T>(fn: () => Promise<T>) => {
    const queries: string[] = [];
    const originalExecute = app.db.execute.bind(app.db);
    const spy = vi.spyOn(app.db, "execute").mockImplementation(((query: Parameters<typeof originalExecute>[0]) => {
      queries.push(String(query));
      return originalExecute(query);
    }) as typeof app.db.execute);
    try {
      const result = await fn();
      return { result, queries };
    } finally {
      spy.mockRestore();
    }
  };

  it("matches status, body, headers, and query count across P7 parity pairs", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const bobCookie = await signUp(app, "Bob");

    const publicRoot = await createNode(app, null, "PublicRoot", true, aliceCookie);
    const secretDir = await createNode(app, publicRoot.id, "SecretDir", true, aliceCookie);
    await setMode(app, secretDir.id, "private", aliceCookie);
    await setSecret(app, secretDir.id, "read", "dir-secret-123", aliceCookie);
    await createNode(app, secretDir.id, "HiddenNote", false, aliceCookie);

    const privateDir = await createNode(app, publicRoot.id, "PrivateDir", true, aliceCookie);
    await setMode(app, privateDir.id, "private", aliceCookie);
    await createNode(app, privateDir.id, "HiddenNoSecret", false, aliceCookie);

    const hiddenUnderPublic = await createNode(app, publicRoot.id, "HiddenUnderPublic", false, aliceCookie);
    await setMode(app, hiddenUnderPublic.id, "private", aliceCookie);

    const secretTreasure = await createNode(app, null, "SecretTreasure", true, aliceCookie);
    await setMode(app, secretTreasure.id, "private", aliceCookie);
    await setSecret(app, secretTreasure.id, "read", "treasure-secret-123", aliceCookie);

    const privateTreasure = await createNode(app, null, "PrivateTreasure", true, aliceCookie);
    await setMode(app, privateTreasure.id, "private", aliceCookie);

    const invalidGrant = `${GRANT_COOKIE_NAME}=bad.token`;
    const staleGrant = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretDir.id,
      level: "read",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherGrant = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: "33333333-3333-4333-8333-333333333333",
      level: "read",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const cookie of [undefined, bobCookie, invalidGrant, staleGrant, otherGrant]) {
      const headers = { "x-forwarded-for": "198.51.100.1", ...(cookie ? { cookie } : {}) };

      // 1. Missing path under secret folder === hidden note under secret folder -> { status: "locked" }
      const missingUnderSecret = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=SecretDir/DoesNotExist",
          headers,
        }),
      );
      const hiddenUnderSecret = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=SecretDir/HiddenNote",
          headers,
        }),
      );
      expect(missingUnderSecret.result.statusCode).toBe(200);
      expect(missingUnderSecret.result.json()).toEqual({ status: "locked" });
      expect(hiddenUnderSecret.result.body).toBe(missingUnderSecret.result.body);
      expect(stableHeaders(hiddenUnderSecret.result.headers)).toEqual(stableHeaders(missingUnderSecret.result.headers));
      expect(hiddenUnderSecret.queries).toHaveLength(missingUnderSecret.queries.length);

      // 2. Missing path under private folder without secret === hidden note under private folder without secret -> 404
      const missingUnderPriv = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir/DoesNotExist",
          headers,
        }),
      );
      const hiddenUnderPriv = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir/HiddenNoSecret",
          headers,
        }),
      );
      expect(missingUnderPriv.result.statusCode).toBe(404);
      expect(hiddenUnderPriv.result.body).toBe(missingUnderPriv.result.body);
      expect(stableHeaders(hiddenUnderPriv.result.headers)).toEqual(stableHeaders(missingUnderPriv.result.headers));
      expect(hiddenUnderPriv.queries).toHaveLength(missingUnderPriv.queries.length);

      // 3. Under public folder: missing === hidden without secret -> 404
      const missingUnderPublic = await captureQueries(() =>
        app.inject({ method: "GET", url: "/api/users/Alice/treasures/PublicRoot/resolve?path=DoesNotExist", headers }),
      );
      const hiddenUnderPub = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=HiddenUnderPublic",
          headers,
        }),
      );
      expect(missingUnderPublic.result.statusCode).toBe(404);
      expect(hiddenUnderPub.result.body).toBe(missingUnderPublic.result.body);
      expect(stableHeaders(hiddenUnderPub.result.headers)).toEqual(stableHeaders(missingUnderPublic.result.headers));
      expect(hiddenUnderPub.queries).toHaveLength(missingUnderPublic.queries.length);

      // 4. Treasure root: private with secret -> locked; private without secret === missing treasure === missing user -> 404
      const rootLocked = await app.inject({
        method: "GET",
        url: "/api/users/Alice/treasures/SecretTreasure/resolve",
        headers,
      });
      expect(rootLocked.statusCode).toBe(200);
      expect(rootLocked.json()).toEqual({ status: "locked" });

      const rootPrivateNoSecret = await captureQueries(() =>
        app.inject({ method: "GET", url: "/api/users/Alice/treasures/PrivateTreasure/resolve", headers }),
      );
      const rootMissingTreasure = await captureQueries(() =>
        app.inject({ method: "GET", url: "/api/users/Alice/treasures/NoSuchTreasure/resolve", headers }),
      );
      const rootMissingUser = await captureQueries(() =>
        app.inject({ method: "GET", url: "/api/users/NoSuchUser/treasures/NoSuchTreasure/resolve", headers }),
      );
      expect(rootPrivateNoSecret.result.statusCode).toBe(404);
      expect(rootMissingTreasure.result.body).toBe(rootPrivateNoSecret.result.body);
      expect(rootMissingUser.result.body).toBe(rootPrivateNoSecret.result.body);
      expect(rootMissingTreasure.queries).toHaveLength(rootPrivateNoSecret.queries.length);
      expect(rootMissingUser.queries).toHaveLength(rootPrivateNoSecret.queries.length);
    }
  });

  it("handles full resolve -> unlock -> resolve flow, public_read write-secret flag, and owner isolation", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const bobCookie = await signUp(app, "Bob");
    const treasure = await createNode(app, null, "Work", true, aliceCookie);
    const secretFolder = await createNode(app, treasure.id, "Vaulted", true, aliceCookie);
    const nestedNote = await createNode(app, secretFolder.id, "Plan", false, aliceCookie);
    await setMode(app, secretFolder.id, "private", aliceCookie);
    await setSecret(app, secretFolder.id, "read", "folder-read-secret", aliceCookie);

    const publicReadNote = await createNode(app, treasure.id, "OpenDoc", false, aliceCookie);
    await setMode(app, publicReadNote.id, "public_read", aliceCookie);
    await setSecret(app, publicReadNote.id, "write", "doc-write-secret", aliceCookie);

    // 1. Locked before unlock
    const before = await app.inject({
      method: "GET",
      url: "/api/users/Alice/treasures/Work/resolve?path=Vaulted/Plan",
      headers: { "x-forwarded-for": "198.51.100.2" },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ status: "locked" });

    // 2. Unlock by path sets cookie scoped to governing node (secretFolder)
    const unlockRes = await app.inject({
      method: "POST",
      url: "/api/users/Alice/treasures/Work/unlock",
      payload: { secret: "folder-read-secret", path: "Vaulted/Plan" },
      headers: { "x-forwarded-for": "198.51.100.2" },
    });
    expect(unlockRes.statusCode).toBe(200);
    expect(unlockRes.json<UnlockNodeResponse>()).toEqual({ level: "read" });
    const grantCookie = String(unlockRes.headers["set-cookie"]).split(";")[0]!;

    // 3. Resolve now returns ok for existing note, and 404 for missing note inside unlocked folder
    const afterExisting = await app.inject({
      method: "GET",
      url: "/api/users/Alice/treasures/Work/resolve?path=Vaulted/Plan",
      headers: { cookie: grantCookie, "x-forwarded-for": "198.51.100.2" },
    });
    expect(afterExisting.statusCode).toBe(200);
    expect(afterExisting.json<ResolvePathResponse>()).toEqual({
      status: "ok",
      node: nestedNote,
      access: { level: "read", isOwner: false, canRaiseWithSecret: false },
    });

    const afterMissing = await app.inject({
      method: "GET",
      url: "/api/users/Alice/treasures/Work/resolve?path=Vaulted/Missing",
      headers: { cookie: grantCookie, "x-forwarded-for": "198.51.100.2" },
    });
    expect(afterMissing.statusCode).toBe(404);

    // 4. public_read with write secret sets canRaiseWithSecret: true
    const pubResolve = await app.inject({
      method: "GET",
      url: "/api/users/Alice/treasures/Work/resolve?path=OpenDoc",
      headers: { "x-forwarded-for": "198.51.100.2" },
    });
    expect(pubResolve.statusCode).toBe(200);
    expect(pubResolve.json<ResolvePathResponse>()).toEqual({
      status: "ok",
      node: publicReadNote,
      access: { level: "read", isOwner: false, canRaiseWithSecret: true },
    });

    // 5. Grant never gives owner access
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/nodes/${secretFolder.id}/access`,
          headers: { cookie: `${bobCookie}; ${grantCookie}` },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("enforces path-unlock parity and shares rate-limit counter across paths under the same governing node", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const treasure = await createNode(app, null, "Work", true, aliceCookie);
    const secretFolder = await createNode(app, treasure.id, "Vaulted", true, aliceCookie);
    await setMode(app, secretFolder.id, "private", aliceCookie);
    await setSecret(app, secretFolder.id, "read", "folder-secret-123", aliceCookie);

    const noSecretDir = await createNode(app, treasure.id, "NoSecret", true, aliceCookie);
    await setMode(app, noSecretDir.id, "private", aliceCookie);

    const verifySpy = vi.spyOn(app.password, "verify");

    const failureCases = [
      { url: "/api/users/NoUser/treasures/Missing/unlock", payload: { secret: "wrong" } },
      { url: "/api/users/Alice/treasures/Missing/unlock", payload: { secret: "wrong" } },
      { url: "/api/users/Alice/treasures/Work/unlock", payload: { secret: "wrong", path: "MissingChild" } },
      { url: "/api/users/Alice/treasures/Work/unlock", payload: { secret: "wrong", path: "NoSecret" } },
      { url: "/api/users/Alice/treasures/Work/unlock", payload: { secret: "wrong", path: "Vaulted/Sub" } },
    ];

    let baseline: Awaited<ReturnType<typeof app.inject>> | null = null;
    let baselineQueryCount = 0;

    for (const [idx, c] of failureCases.entries()) {
      verifySpy.mockClear();
      const { result: res, queries } = await captureQueries(() =>
        app.inject({
          method: "POST",
          url: c.url,
          payload: c.payload,
          headers: { "x-forwarded-for": `203.0.113.${idx + 10}` },
        }),
      );
      expect(res.statusCode).toBe(401);
      expect(res.headers["set-cookie"]).toBeUndefined();
      expect(verifySpy).toHaveBeenCalledTimes(2);
      if (!baseline) {
        baseline = res;
        baselineQueryCount = queries.length;
      } else {
        expect(res.body).toBe(baseline.body);
        expect(stableHeaders(res.headers)).toEqual(stableHeaders(baseline.headers));
        expect(queries).toHaveLength(baselineQueryCount);
      }
    }
    verifySpy.mockRestore();

    // Varying path under the same governing node (secretFolder) shares the same 10-attempt counter.
    const attackerHeader = { "x-forwarded-for": "203.0.113.200" };
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({
        method: "POST",
        url: "/api/users/Alice/treasures/Work/unlock",
        payload: { secret: "wrong-secret", path: `Vaulted/Path${i}` },
        headers: attackerHeader,
      });
      expect(res.statusCode).toBe(401);
      expect(res.json<{ remainingAttempts: number }>().remainingAttempts).toBe(9 - i);
    }

    const lockedRes = await app.inject({
      method: "POST",
      url: "/api/users/Alice/treasures/Work/unlock",
      payload: { secret: "folder-secret-123", path: "Vaulted/BrandNewPath" },
      headers: attackerHeader,
    });
    expect(lockedRes.statusCode).toBe(429);
    expect(Number(lockedRes.headers["retry-after"])).toBeGreaterThan(0);
  }, 30_000);

  it("rate-limits resolve per IP before hitting the database", async () => {
    const headers = { "x-forwarded-for": "198.51.100.77" };
    for (let i = 0; i < RESOLVE_MAX_REQUESTS_PER_IP; i++) {
      const res = await app.inject({
        method: "GET",
        url: "/api/users/NoSuchUser/treasures/Missing/resolve",
        headers,
      });
      expect(res.statusCode).toBe(404);
    }

    const { result: blocked, queries } = await captureQueries(() =>
      app.inject({
        method: "GET",
        url: "/api/users/NoSuchUser/treasures/Missing/resolve",
        headers,
      }),
    );
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect(queries).toHaveLength(0);
  });

  it("resolves public notes inside private folders/treasures while keeping P7 parity and owner/grant access", async () => {
    const aliceCookie = await signUp(app, "Alice");
    const bobCookie = await signUp(app, "Bob");

    const publicRoot = await createNode(app, null, "PublicRoot", true, aliceCookie);
    const privateDir = await createNode(app, publicRoot.id, "PrivateDir", true, aliceCookie);
    await setMode(app, privateDir.id, "private", aliceCookie);

    const publicInPrivateDir = await createNode(app, privateDir.id, "OpenInPrivate", false, aliceCookie);
    await setMode(app, publicInPrivateDir.id, "public_read", aliceCookie);

    const privateInPrivateDir = await createNode(app, privateDir.id, "ClosedInPrivate", false, aliceCookie);
    await setMode(app, privateInPrivateDir.id, "private", aliceCookie);

    const secretDir = await createNode(app, publicRoot.id, "SecretDir", true, aliceCookie);
    await setMode(app, secretDir.id, "private", aliceCookie);
    await setSecret(app, secretDir.id, "read", "secret-dir-pass", aliceCookie);
    const inheritedInSecretDir = await createNode(app, secretDir.id, "InheritedSecret", false, aliceCookie);

    const privateTreasure = await createNode(app, null, "PrivateTreasure", true, aliceCookie);
    await setMode(app, privateTreasure.id, "private", aliceCookie);
    const publicInPrivateTreasure = await createNode(app, privateTreasure.id, "PublicLeaf", false, aliceCookie);
    await setMode(app, publicInPrivateTreasure.id, "public_read", aliceCookie);

    for (const [idx, cookie] of ([undefined, bobCookie] as const).entries()) {
      const headers = { "x-forwarded-for": `198.51.100.${90 + idx}`, ...(cookie ? { cookie } : {}) };

      // 1. public_read note inside private folder -> 200 ok, no ancestor metadata leaked
      const okInPrivateDir = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir/OpenInPrivate",
          headers,
        }),
      );
      expect(okInPrivateDir.result.statusCode).toBe(200);
      expect(okInPrivateDir.result.json<ResolvePathResponse>()).toEqual({
        status: "ok",
        node: publicInPrivateDir,
        access: { level: "read", isOwner: false, canRaiseWithSecret: false },
      });
      expect(okInPrivateDir.result.body).not.toContain("PrivateDir");
      expect(okInPrivateDir.result.body).not.toContain(privateDir.displayName);

      // 2. public_read note inside private treasure -> 200 ok, no treasure metadata leaked
      const okInPrivateTreasure = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PrivateTreasure/resolve?path=PublicLeaf",
          headers,
        }),
      );
      expect(okInPrivateTreasure.result.statusCode).toBe(200);
      expect(okInPrivateTreasure.result.json<ResolvePathResponse>()).toEqual({
        status: "ok",
        node: publicInPrivateTreasure,
        access: { level: "read", isOwner: false, canRaiseWithSecret: false },
      });
      expect(okInPrivateTreasure.result.body).not.toContain("PrivateTreasure");

      // 3. private note inside private folder === missing note inside private folder -> 404 + P7 parity
      const privateChild = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir/ClosedInPrivate",
          headers,
        }),
      );
      const missingChild = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir/DoesNotExist",
          headers,
        }),
      );
      const ancestorDir = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=PrivateDir",
          headers,
        }),
      );
      expect(privateChild.result.statusCode).toBe(404);
      expect(privateChild.result.body).toBe(missingChild.result.body);
      expect(stableHeaders(privateChild.result.headers)).toEqual(stableHeaders(missingChild.result.headers));
      expect(privateChild.queries).toHaveLength(missingChild.queries.length);
      expect(ancestorDir.result.statusCode).toBe(404);
      expect(ancestorDir.result.body).toBe(missingChild.result.body);
      expect(ancestorDir.queries).toHaveLength(missingChild.queries.length);
      expect(okInPrivateDir.queries).toHaveLength(missingChild.queries.length);

      // 4. inherited note inside secret folder === missing note inside secret folder -> locked + P7 parity
      const lockedChild = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=SecretDir/InheritedSecret",
          headers,
        }),
      );
      const lockedMissing = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice/treasures/PublicRoot/resolve?path=SecretDir/DoesNotExist",
          headers,
        }),
      );
      expect(lockedChild.result.statusCode).toBe(200);
      expect(lockedChild.result.json()).toEqual({ status: "locked" });
      expect(lockedChild.result.body).toBe(lockedMissing.result.body);
      expect(stableHeaders(lockedChild.result.headers)).toEqual(stableHeaders(lockedMissing.result.headers));
      expect(lockedChild.queries).toHaveLength(lockedMissing.queries.length);
    }

    // 5. Owner still sees everything
    for (const [path, expectedNode] of [
      ["PrivateDir", privateDir],
      ["PrivateDir/OpenInPrivate", publicInPrivateDir],
      ["PrivateDir/ClosedInPrivate", privateInPrivateDir],
      ["SecretDir/InheritedSecret", inheritedInSecretDir],
    ] as const) {
      const ownerRes = await app.inject({
        method: "GET",
        url: `/api/users/Alice/treasures/PublicRoot/resolve?path=${path}`,
        headers: { cookie: aliceCookie, "x-forwarded-for": "198.51.100.95" },
      });
      expect(ownerRes.statusCode).toBe(200);
      expect(ownerRes.json<ResolvePathResponse>()).toEqual({
        status: "ok",
        node: expectedNode,
        access: { level: "write", isOwner: true, canRaiseWithSecret: false },
      });
    }

    // 6. Valid grant for an ancestor still unlocks inherited descendants
    const unlockRes = await app.inject({
      method: "POST",
      url: "/api/users/Alice/treasures/PublicRoot/unlock",
      payload: { secret: "secret-dir-pass", path: "SecretDir/InheritedSecret" },
      headers: { "x-forwarded-for": "198.51.100.96" },
    });
    expect(unlockRes.statusCode).toBe(200);
    const grantCookie = String(unlockRes.headers["set-cookie"]).split(";")[0]!;

    const unlockedChild = await app.inject({
      method: "GET",
      url: "/api/users/Alice/treasures/PublicRoot/resolve?path=SecretDir/InheritedSecret",
      headers: { cookie: grantCookie, "x-forwarded-for": "198.51.100.96" },
    });
    expect(unlockedChild.statusCode).toBe(200);
    expect(unlockedChild.json<ResolvePathResponse>()).toEqual({
      status: "ok",
      node: inheritedInSecretDir,
      access: { level: "read", isOwner: false, canRaiseWithSecret: false },
    });
  });
});
