import type { UserProfileResponse } from "@diamomd/shared/users";
import type { VaultNode } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { nodeSecrets } from "../../db/schema.js";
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

function expectIdenticalResponse(
  actual: Awaited<ReturnType<typeof app.inject>>,
  baseline: Awaited<ReturnType<typeof app.inject>>,
) {
  expect(actual.statusCode).toBe(baseline.statusCode);
  expect(actual.body).toBe(baseline.body);
  expect(actual.headers["content-length"]).toBe(baseline.headers["content-length"]);
  expect(actual.headers["cache-control"]).toBe(baseline.headers["cache-control"]);
  expect(stableHeaders(actual.headers)).toEqual(stableHeaders(baseline.headers));
}

async function captureQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: string[] }> {
  const queries: string[] = [];
  const spy = vi.spyOn(app.db.$client, "query");
  try {
    const result = await fn();
    for (const call of spy.mock.calls) {
      const first = call[0] as string | { text?: string };
      queries.push(typeof first === "string" ? first : (first.text ?? ""));
    }
    return { result, queries };
  } finally {
    spy.mockRestore();
  }
}

describe("Etapa 5: vault node listings and user treasure listings", () => {
  it("hides private root vaults identically to missing vaults and filters hidden subtrees in GET /vaults/:vaultId/nodes", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");

    const privateVault = await createOwnedNode(null, "PrivateRoot", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateVault.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await createOwnedNode(privateVault.id, "SecretDoc", false, aliceCookie);

    const secretVault = await createOwnedNode(null, "SecretRoot", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretVault.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretVault.id}/access/secrets/read`,
      payload: { secret: "root-secret-value" },
      headers: { cookie: aliceCookie },
    });

    const missingVaultId = "33333333-3333-4333-8333-333333333333";
    const invalidGrantCookie = `${GRANT_COOKIE_NAME}=bad.token`;
    const staleGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretVault.id,
      level: "read",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherNodeGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: missingVaultId,
      level: "read",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const cookie of [undefined, carolCookie, invalidGrantCookie, staleGrantCookie, otherNodeGrantCookie]) {
      const { result: missingRes, queries: missingQueries } = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: `/api/vaults/${missingVaultId}/nodes`,
          headers: cookie ? { cookie } : {},
        }),
      );
      expect(missingRes.statusCode).toBe(404);

      for (const hiddenId of [privateVault.id, secretVault.id]) {
        const { result: hiddenRes, queries: hiddenQueries } = await captureQueries(() =>
          app.inject({
            method: "GET",
            url: `/api/vaults/${hiddenId}/nodes`,
            headers: cookie ? { cookie } : {},
          }),
        );
        expectIdenticalResponse(hiddenRes, missingRes);
        expect(hiddenQueries).toEqual(missingQueries);
      }
    }

    // Public root with mixed subtree: private folder, public child under private folder, and Bob allowlist folder.
    const publicVault = await createOwnedNode(null, "PublicRoot", true, aliceCookie);
    const publicDir = await createOwnedNode(publicVault.id, "PublicDir", true, aliceCookie);
    await createOwnedNode(publicDir.id, "PublicNote", false, aliceCookie);
    const hiddenNote = await createOwnedNode(publicDir.id, "HiddenNote", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${hiddenNote.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });

    const privateDir = await createOwnedNode(publicVault.id, "PrivateDir", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateDir.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    const publicUnderPrivate = await createOwnedNode(privateDir.id, "PublicChildUnderPrivate", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${publicUnderPrivate.id}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: aliceCookie },
    });

    const bobDir = await createOwnedNode(publicVault.id, "BobDir", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${bobDir.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${bobDir.id}/access/allowlists/read/Bob`,
      headers: { cookie: aliceCookie },
    });
    await createOwnedNode(bobDir.id, "BobNote", false, aliceCookie);

    const namesFor = async (cookie?: string) => {
      const res = await app.inject({
        method: "GET",
        url: `/api/vaults/${publicVault.id}/nodes`,
        headers: cookie ? { cookie } : {},
      });
      expect(res.statusCode).toBe(200);
      return res
        .json<{ nodes: VaultNode[] }>()
        .nodes.map((n) => n.name)
        .sort();
    };

    expect(await namesFor(undefined)).toEqual(["publicdir", "publicnote"]);
    expect(await namesFor(carolCookie)).toEqual(["publicdir", "publicnote"]);
    expect(await namesFor(bobCookie)).toEqual(["bobdir", "bobnote", "publicdir", "publicnote"]);
    expect(await namesFor(aliceCookie)).toEqual([
      "bobdir",
      "bobnote",
      "hiddennote",
      "privatedir",
      "publicchildunderprivate",
      "publicdir",
      "publicnote",
    ]);

    // Anonymous vaults continue working.
    const anonVault = await app.inject({
      method: "POST",
      url: "/api/vaults/open",
      payload: { name: "AnonVault" },
    });
    const anonVaultId = anonVault.json<{ id: string }>().id;
    await app.inject({
      method: "POST",
      url: `/api/vaults/${anonVaultId}/notes`,
      payload: { path: "AnonNote" },
    });
    const anonNodes = await app.inject({ method: "GET", url: `/api/vaults/${anonVaultId}/nodes` });
    expect(anonNodes.statusCode).toBe(200);
    expect(anonNodes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.name)).toEqual(["anonnote"]);
  });

  it("hides private treasures identically to empty profiles in GET /users/:username", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");
    await signUp("EmptyUser");

    const privateOnly = await createOwnedNode(null, "OnlyPrivate", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateOnly.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });

    const secretOnly = await createOwnedNode(null, "WithSecret", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretOnly.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretOnly.id}/access/secrets/read`,
      payload: { secret: "treasure-secret" },
      headers: { cookie: aliceCookie },
    });

    const invalidUserGrantCookie = `${GRANT_COOKIE_NAME}=bad.token`;
    const staleUserGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretOnly.id,
      level: "read",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherUserGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: "33333333-3333-4333-8333-333333333333",
      level: "read",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const cookie of [undefined, carolCookie, invalidUserGrantCookie, staleUserGrantCookie, otherUserGrantCookie]) {
      const { result: emptyRes, queries: emptyQueries } = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/EmptyUser",
          headers: cookie ? { cookie } : {},
        }),
      );
      const { result: privateOnlyRes, queries: privateOnlyQueries } = await captureQueries(() =>
        app.inject({
          method: "GET",
          url: "/api/users/Alice",
          headers: cookie ? { cookie } : {},
        }),
      );
      expect(emptyRes.statusCode).toBe(200);
      expect(privateOnlyRes.statusCode).toBe(emptyRes.statusCode);
      expect(privateOnlyRes.json<UserProfileResponse>().treasures).toEqual([]);
      expect(privateOnlyRes.json<UserProfileResponse>().canCreateTreasure).toBe(false);
      expect(privateOnlyRes.headers["cache-control"]).toBe(emptyRes.headers["cache-control"]);
      expect(privateOnlyQueries).toEqual(emptyQueries);
    }

    // Add a public treasure and allow Bob on privateOnly.
    await createOwnedNode(null, "PublicTreasure", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateOnly.id}/access/allowlists/read/Bob`,
      headers: { cookie: aliceCookie },
    });

    const namesFor = async (cookie?: string) => {
      const res = await app.inject({
        method: "GET",
        url: "/api/users/Alice",
        headers: cookie ? { cookie } : {},
      });
      expect(res.statusCode).toBe(200);
      return res.json<UserProfileResponse>().treasures.map((t) => t.name);
    };

    expect(await namesFor(undefined)).toEqual(["publictreasure"]);
    expect(await namesFor(carolCookie)).toEqual(["publictreasure"]);
    expect(await namesFor(bobCookie)).toEqual(["publictreasure", "onlyprivate"]);
    expect(await namesFor(aliceCookie)).toEqual(["publictreasure", "withsecret", "onlyprivate"]);
  });

  it("produces identical vault listings whether a private folder (with or without secret) contains hidden paths or nothing", async () => {
    const aliceCookie = await signUp("Alice");
    const carolCookie = await signUp("Carol");

    const vault = await createOwnedNode(null, "SameVault", true, aliceCookie);
    await createOwnedNode(vault.id, "SharedNote", false, aliceCookie);

    const privateDir = await createOwnedNode(vault.id, "PrivateDir", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateDir.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });

    const secretDir = await createOwnedNode(vault.id, "SecretDir", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretDir.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretDir.id}/access/secrets/read`,
      payload: { secret: "folder-secret" },
      headers: { cookie: aliceCookie },
    });

    const beforeAnon = await app.inject({ method: "GET", url: `/api/vaults/${vault.id}/nodes` });
    const beforeCarol = await app.inject({
      method: "GET",
      url: `/api/vaults/${vault.id}/nodes`,
      headers: { cookie: carolCookie },
    });

    await createOwnedNode(privateDir.id, "HiddenInPrivate", false, aliceCookie);
    await createOwnedNode(secretDir.id, "HiddenInSecret", false, aliceCookie);

    const afterAnon = await app.inject({ method: "GET", url: `/api/vaults/${vault.id}/nodes` });
    const afterCarol = await app.inject({
      method: "GET",
      url: `/api/vaults/${vault.id}/nodes`,
      headers: { cookie: carolCookie },
    });

    expect(afterAnon.statusCode).toBe(200);
    expectIdenticalResponse(afterAnon, beforeAnon);
    expectIdenticalResponse(afterCarol, beforeCarol);
    expect(afterAnon.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.name)).toEqual(["sharednote"]);

    // A valid grant cookie for secretDir reveals both secretDir and its descendant HiddenInSecret.
    const [secretDirRow] = await app.db.select().from(nodeSecrets);
    const dirGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretDir.id,
      level: "read",
      secretId: secretDirRow!.secretId,
    })}`;
    const unlockedList = await app.inject({
      method: "GET",
      url: `/api/vaults/${vault.id}/nodes`,
      headers: { cookie: dirGrantCookie },
    });
    expect(unlockedList.statusCode).toBe(200);
    const unlockedNames = unlockedList.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.name);
    expect(unlockedNames).toHaveLength(3);
    expect(unlockedNames).toEqual(expect.arrayContaining(["secretdir", "sharednote", "hiddeninsecret"]));
  });

  it("P8: omits inaccessible/secret nodes and hidden-ancestor public notes, keeps owner full view, and uses O(1) queries", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault = await createOwnedNode(null, "TreeVault", true, aliceCookie);
    const firstChild = await createOwnedNode(vault.id, "Child0", false, aliceCookie);

    const { result: baselineRes, queries: baselineQueries } = await captureQueries(() =>
      app.inject({
        method: "GET",
        url: `/api/vaults/${vault.id}/nodes`,
        headers: { cookie: bobCookie },
      }),
    );
    expect(baselineRes.statusCode).toBe(200);
    expect(baselineRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id)).toEqual([firstChild.id]);

    // Add many more children, a private folder with a public_read child, and a secret folder with mixed children.
    for (let i = 1; i <= 10; i++) {
      await createOwnedNode(vault.id, `Child${i}`, false, aliceCookie);
    }

    const privateFolder = await createOwnedNode(vault.id, "PrivateFolder", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    const publicInPrivate = await createOwnedNode(privateFolder.id, "PublicInPrivate", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${publicInPrivate.id}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: aliceCookie },
    });

    const secretFolder = await createOwnedNode(vault.id, "SecretFolder", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretFolder.id}/access/secrets/read`,
      payload: { secret: "tree-secret" },
      headers: { cookie: aliceCookie },
    });
    const accessibleInSecret = await createOwnedNode(secretFolder.id, "AccessibleInSecret", false, aliceCookie);
    const privateInSecret = await createOwnedNode(secretFolder.id, "PrivateInSecret", false, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateInSecret.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });

    // Visitor without grant: sees only the 11 public root children, with the exact same query count as 1 child.
    const { result: visitorRes, queries: visitorQueries } = await captureQueries(() =>
      app.inject({
        method: "GET",
        url: `/api/vaults/${vault.id}/nodes`,
        headers: { cookie: bobCookie },
      }),
    );
    expect(visitorRes.statusCode).toBe(200);
    expect(visitorQueries).toHaveLength(baselineQueries.length);
    const visitorNames = visitorRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.name);
    expect(visitorNames).toHaveLength(11);
    expect(visitorNames).not.toContain("privatefolder");
    expect(visitorNames).not.toContain("publicinprivate");
    expect(visitorNames).not.toContain("secretfolder");
    expect(visitorNames).not.toContain("accessibleinsecret");
    expect(visitorNames).not.toContain("privateinsecret");

    // Visitor with grant on secretFolder: sees secretFolder and accessibleInSecret, still not privateInSecret or publicInPrivate.
    const secretRows = await app.db.select().from(nodeSecrets);
    const secretRow = secretRows.find((r) => r.nodeId === secretFolder.id)!;
    const grantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretFolder.id,
      level: "read",
      secretId: secretRow.secretId,
    })}`;
    const unlockedRes = await app.inject({
      method: "GET",
      url: `/api/vaults/${vault.id}/nodes`,
      headers: { cookie: `${bobCookie}; ${grantCookie}` },
    });
    expect(unlockedRes.statusCode).toBe(200);
    const unlockedIds = unlockedRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id);
    expect(unlockedIds).toContain(secretFolder.id);
    expect(unlockedIds).toContain(accessibleInSecret.id);
    expect(unlockedIds).not.toContain(privateInSecret.id);
    expect(unlockedIds).not.toContain(publicInPrivate.id);

    // Owner sees all 16 nodes.
    const ownerRes = await app.inject({
      method: "GET",
      url: `/api/vaults/${vault.id}/nodes`,
      headers: { cookie: aliceCookie },
    });
    expect(ownerRes.statusCode).toBe(200);
    expect(ownerRes.json<{ nodes: VaultNode[] }>().nodes).toHaveLength(16);
  });
});
