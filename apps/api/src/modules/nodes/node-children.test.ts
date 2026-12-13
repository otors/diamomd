import type { AccessMode, VaultNode } from "@diamomd/shared/vaults";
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

async function setMode(nodeId: string, mode: AccessMode, cookie: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access`,
    payload: { mode },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
}

async function setSecret(nodeId: string, level: "read" | "write", secret: string, cookie: string) {
  const res = await app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access/secrets/${level}`,
    payload: { secret },
    headers: { cookie },
  });
  expect(res.statusCode).toBe(204);
}

function stableHeaders(headers: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "date"));
}

async function captureQueries<T>(fn: () => Promise<T>) {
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
}

describe("GET /api/nodes/:nodeId/children", () => {
  it("returns only accessible direct children for anonymous, allowlist, grant, and owner viewers without leaking access fields", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");

    const vault = await createOwnedNode(null, "MainVault", true, aliceCookie);
    const folder = await createOwnedNode(vault.id, "SharedFolder", true, aliceCookie);

    const publicChild = await createOwnedNode(folder.id, "PublicChild", false, aliceCookie);
    const grandchild = await createOwnedNode(publicChild.id, "Grandchild", false, aliceCookie);

    const privateChild = await createOwnedNode(folder.id, "PrivateChild", false, aliceCookie);
    await setMode(privateChild.id, "private", aliceCookie);

    const allowlistChild = await createOwnedNode(folder.id, "BobOnlyChild", false, aliceCookie);
    await setMode(allowlistChild.id, "private", aliceCookie);
    const allowRes = await app.inject({
      method: "PUT",
      url: `/api/nodes/${allowlistChild.id}/access/allowlists/read/Bob`,
      headers: { cookie: aliceCookie },
    });
    expect(allowRes.statusCode).toBe(204);

    const secretChild = await createOwnedNode(folder.id, "SecretChild", true, aliceCookie);
    await setMode(secretChild.id, "private", aliceCookie);
    await setSecret(secretChild.id, "read", "child-secret-123", aliceCookie);
    await createOwnedNode(secretChild.id, "InsideSecret", false, aliceCookie);

    // Anonymous: only publicChild (never grandchild, privateChild, allowlistChild, or secretChild)
    const anonRes = await app.inject({ method: "GET", url: `/api/nodes/${folder.id}/children` });
    expect(anonRes.statusCode).toBe(200);
    const anonBody = anonRes.json<{ nodes: VaultNode[] }>();
    expect(anonBody.nodes).toEqual([publicChild]);
    expect(Object.keys(anonBody.nodes[0]!).sort()).toEqual([
      "displayName",
      "extension",
      "id",
      "isFolder",
      "name",
      "parentId",
    ]);

    // Unlisted signed-in user (Carol): same as anonymous
    const carolRes = await app.inject({
      method: "GET",
      url: `/api/nodes/${folder.id}/children`,
      headers: { cookie: carolCookie },
    });
    expect(carolRes.statusCode).toBe(200);
    expect(carolRes.json<{ nodes: VaultNode[] }>().nodes).toEqual([publicChild]);

    // Allowlisted user (Bob): sees publicChild and allowlistChild
    const bobRes = await app.inject({
      method: "GET",
      url: `/api/nodes/${folder.id}/children`,
      headers: { cookie: bobCookie },
    });
    expect(bobRes.statusCode).toBe(200);
    expect(bobRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id)).toEqual([allowlistChild.id, publicChild.id]);

    // Grant holder for secretChild: now sees secretChild too (still not privateChild or allowlistChild)
    const [secretRow] = await app.db.select().from(nodeSecrets);
    const grantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretChild.id,
      level: "read",
      secretId: secretRow!.secretId,
    })}`;
    const grantRes = await app.inject({
      method: "GET",
      url: `/api/nodes/${folder.id}/children`,
      headers: { cookie: `${carolCookie}; ${grantCookie}` },
    });
    expect(grantRes.statusCode).toBe(200);
    expect(grantRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id)).toEqual([publicChild.id, secretChild.id]);

    // Owner (Alice): sees all 4 direct children of folder, still not grandchild
    const ownerRes = await app.inject({
      method: "GET",
      url: `/api/nodes/${folder.id}/children`,
      headers: { cookie: aliceCookie },
    });
    expect(ownerRes.statusCode).toBe(200);
    const ownerIds = ownerRes.json<{ nodes: VaultNode[] }>().nodes.map((n) => n.id);
    expect(ownerIds).toEqual([allowlistChild.id, privateChild.id, publicChild.id, secretChild.id]);
    expect(ownerIds).not.toContain(grandchild.id);
  });

  it("matches 404 status, body, headers, and query count across missing, anonymous, private, and ungranted secret parents", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault = await createOwnedNode(null, "Vault", true, aliceCookie);
    const privateParent = await createOwnedNode(vault.id, "PrivateParent", true, aliceCookie);
    await setMode(privateParent.id, "private", aliceCookie);
    const publicChildInPrivate = await createOwnedNode(privateParent.id, "PublicChild", false, aliceCookie);
    await setMode(publicChildInPrivate.id, "public_read", aliceCookie);

    const secretParent = await createOwnedNode(vault.id, "SecretParent", true, aliceCookie);
    await setMode(secretParent.id, "private", aliceCookie);
    await setSecret(secretParent.id, "read", "parent-secret-123", aliceCookie);
    const publicChildInSecret = await createOwnedNode(secretParent.id, "PublicInSecret", false, aliceCookie);
    await setMode(publicChildInSecret.id, "public_read", aliceCookie);

    const anonVault = await app.inject({
      method: "POST",
      url: "/api/vaults/open",
      payload: { name: "AnonRoot" },
    });
    const anonVaultId = anonVault.json<{ id: string }>().id;
    const anonNote = await app.inject({
      method: "POST",
      url: `/api/vaults/${anonVaultId}/notes`,
      payload: { path: "AnonNote" },
    });
    const anonNoteId = anonNote.json<{ id: string }>().id;

    const missingId = "33333333-3333-4333-8333-333333333333";

    for (const cookie of [undefined, bobCookie]) {
      const headers = cookie ? { cookie } : {};
      const baseline = await captureQueries(() =>
        app.inject({ method: "GET", url: `/api/nodes/${missingId}/children`, headers }),
      );
      expect(baseline.result.statusCode).toBe(404);
      expect(baseline.result.json()).toEqual({ error: "NODE_NOT_FOUND", message: "No owned node has this id." });

      for (const hiddenId of [privateParent.id, secretParent.id, anonNoteId]) {
        const current = await captureQueries(() =>
          app.inject({ method: "GET", url: `/api/nodes/${hiddenId}/children`, headers }),
        );
        expect(current.result.statusCode).toBe(404);
        expect(current.result.body).toBe(baseline.result.body);
        expect(stableHeaders(current.result.headers)).toEqual(stableHeaders(baseline.result.headers));
        expect(current.queries).toHaveLength(baseline.queries.length);
      }
    }

    // Once granted on secretParent, listing its children succeeds and shows publicChildInSecret.
    const secretRows = await app.db.select().from(nodeSecrets);
    const secretRow = secretRows.find((r) => r.nodeId === secretParent.id)!;
    const grantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretParent.id,
      level: "read",
      secretId: secretRow.secretId,
    })}`;
    const unlockedRes = await app.inject({
      method: "GET",
      url: `/api/nodes/${secretParent.id}/children`,
      headers: { cookie: grantCookie },
    });
    expect(unlockedRes.statusCode).toBe(200);
    expect(unlockedRes.json<{ nodes: VaultNode[] }>().nodes).toEqual([publicChildInSecret]);
  });

  it("uses a constant number of SQL queries regardless of child count", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");

    const vault = await createOwnedNode(null, "PerfVault", true, aliceCookie);
    const parent = await createOwnedNode(vault.id, "Parent", true, aliceCookie);
    await createOwnedNode(parent.id, "Child0", false, aliceCookie);

    const oneChild = await captureQueries(() =>
      app.inject({
        method: "GET",
        url: `/api/nodes/${parent.id}/children`,
        headers: { cookie: bobCookie },
      }),
    );
    expect(oneChild.result.statusCode).toBe(200);

    for (let i = 1; i <= 10; i++) {
      await createOwnedNode(parent.id, `Child${i}`, false, aliceCookie);
    }

    const manyChildren = await captureQueries(() =>
      app.inject({
        method: "GET",
        url: `/api/nodes/${parent.id}/children`,
        headers: { cookie: bobCookie },
      }),
    );
    expect(manyChildren.result.statusCode).toBe(200);
    expect(manyChildren.result.json<{ nodes: VaultNode[] }>().nodes).toHaveLength(11);
    expect(manyChildren.queries).toHaveLength(oneChild.queries.length);
  });
});
