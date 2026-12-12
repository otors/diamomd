import type { VaultNode } from "@diamomd/shared/vaults";
import { eq, sql } from "drizzle-orm";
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

describe("Etapa 4: node and access routes indistinguishable Not Found", () => {
  it("matches missing and hidden nodes across POST /nodes, PATCH/DELETE /nodes/:nodeId, and /nodes/:nodeId/access*", async () => {
    const aliceCookie = await signUp("Alice");
    const bobCookie = await signUp("Bob");
    const carolCookie = await signUp("Carol");

    const privateFolder = await createOwnedNode(null, "PrivateVault", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    // Bob can read PrivateVault, so Bob must get 403 rather than 404 on owner/write actions.
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${privateFolder.id}/access/allowlists/read/Bob`,
      headers: { cookie: aliceCookie },
    });
    await createOwnedNode(privateFolder.id, "ExistingChild", false, aliceCookie);

    const secretFolder = await createOwnedNode(null, "SecretVault", true, aliceCookie);
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretFolder.id}/access`,
      payload: { mode: "private" },
      headers: { cookie: aliceCookie },
    });
    await app.inject({
      method: "PUT",
      url: `/api/nodes/${secretFolder.id}/access/secrets/write`,
      payload: { secret: "shared-secret-value" },
      headers: { cookie: aliceCookie },
    });

    const inheritedFolder = await createOwnedNode(privateFolder.id, "NestedFolder", true, aliceCookie);

    const missingId = "33333333-3333-4333-8333-333333333333";
    const hiddenIds = [privateFolder.id, secretFolder.id, inheritedFolder.id];

    const requestsFor = (
      id: string,
    ): Array<{
      method: "POST" | "PATCH" | "PUT" | "DELETE";
      url: string;
      payload?: Record<string, unknown>;
      expectedStatus: number;
    }> => [
      {
        method: "POST",
        url: "/api/nodes",
        payload: { parentId: id, name: "NewNote", isFolder: false },
        expectedStatus: 404,
      },
      // Conflict / invalid body must behave identically for missing and hidden.
      {
        method: "POST",
        url: "/api/nodes",
        payload: { parentId: id, name: "ExistingChild", isFolder: false },
        expectedStatus: 404,
      },
      { method: "POST", url: "/api/nodes", payload: { parentId: id, name: "", isFolder: false }, expectedStatus: 400 },
      { method: "PATCH", url: `/api/nodes/${id}`, payload: { name: "Renamed" }, expectedStatus: 404 },
      { method: "DELETE", url: `/api/nodes/${id}`, expectedStatus: 404 },
      { method: "PUT", url: `/api/nodes/${id}/access`, payload: { mode: "public_write" }, expectedStatus: 404 },
      { method: "PUT", url: `/api/nodes/${id}/access`, payload: { mode: "invalid_mode" }, expectedStatus: 400 },
      { method: "DELETE", url: `/api/nodes/${id}/access`, expectedStatus: 404 },
      { method: "PUT", url: `/api/nodes/${id}/access/allowlists/write/Carol`, expectedStatus: 404 },
      { method: "PUT", url: `/api/nodes/${id}/access/allowlists/write/MissingUser`, expectedStatus: 404 },
      { method: "DELETE", url: `/api/nodes/${id}/access/allowlists/write/MissingUser`, expectedStatus: 404 },
      { method: "PUT", url: `/api/nodes/${id}/access/allowlists/write/bad_user`, expectedStatus: 400 },
      {
        method: "PUT",
        url: `/api/nodes/${id}/access/secrets/read`,
        payload: { secret: "shared-secret-value" },
        expectedStatus: 404,
      },
      { method: "DELETE", url: `/api/nodes/${id}/access/secrets/write`, expectedStatus: 404 },
    ];

    const countBefore = await app.db.execute<{ count: string }>(sql`SELECT count(*)::text AS count FROM nodes`);

    const missingRequests = requestsFor(missingId);
    const invalidGrantCookie = `${GRANT_COOKIE_NAME}=invalid.token`;
    const staleGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretFolder.id,
      level: "write",
      secretId: "99999999-9999-4999-8999-999999999999",
    })}`;
    const otherNodeGrantCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: missingId,
      level: "write",
      secretId: "88888888-8888-4888-8888-888888888888",
    })}`;

    for (const cookie of [undefined, carolCookie, invalidGrantCookie, staleGrantCookie, otherNodeGrantCookie]) {
      const hasAuthCookie = cookie === carolCookie;
      for (const [index, spec] of missingRequests.entries()) {
        const { result: baseline, queries: baselineQueries } = await captureQueries(() =>
          app.inject({
            method: spec.method,
            url: spec.url,
            ...(spec.payload !== undefined ? { payload: spec.payload } : {}),
            headers: cookie ? { cookie } : {},
          }),
        );
        // Unauthenticated requests on /access* return 401 before looking up the node.
        if (!hasAuthCookie && spec.url.includes("/access") && spec.expectedStatus === 404) {
          expect(baseline.statusCode).toBe(401);
        } else {
          expect(baseline.statusCode).toBe(spec.expectedStatus);
        }

        for (const hiddenId of hiddenIds) {
          const hiddenSpec = requestsFor(hiddenId)[index]!;
          const { result: actual, queries: hiddenQueries } = await captureQueries(() =>
            app.inject({
              method: hiddenSpec.method,
              url: hiddenSpec.url,
              ...(hiddenSpec.payload !== undefined ? { payload: hiddenSpec.payload } : {}),
              headers: cookie ? { cookie } : {},
            }),
          );
          expectIdenticalResponse(actual, baseline);
          expect(hiddenQueries).toEqual(baselineQueries);
        }
      }
    }

    // Read-capable non-owner (Bob) receives 403 on write/owner actions for PrivateVault.
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/nodes",
          payload: { parentId: privateFolder.id, name: "ForbiddenNote", isFolder: false },
          headers: { cookie: bobCookie },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/nodes/${privateFolder.id}/access`,
          payload: { mode: "public_write" },
          headers: { cookie: bobCookie },
        })
      ).statusCode,
    ).toBe(403);

    // Nothing was created or deleted by any rejected call.
    const countAfter = await app.db.execute<{ count: string }>(sql`SELECT count(*)::text AS count FROM nodes`);
    expect(countAfter.rows[0]?.count).toBe(countBefore.rows[0]?.count);

    // A valid write grant cookie allows POST /api/nodes under secretFolder.
    const [secretRow] = await app.db.select().from(nodeSecrets).where(eq(nodeSecrets.nodeId, secretFolder.id));
    const secretWriteCookie = `${GRANT_COOKIE_NAME}=${signGrant({
      nodeId: secretFolder.id,
      level: "write",
      secretId: secretRow!.secretId,
    })}`;
    const createdViaGrant = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: secretFolder.id, name: "GrantedChild", isFolder: false },
      headers: { cookie: secretWriteCookie },
    });
    expect(createdViaGrant.statusCode).toBe(200);
    expect(createdViaGrant.json<VaultNode>().parentId).toBe(secretFolder.id);

    // Owner (Alice) still succeeds.
    const createdByOwner = await createOwnedNode(privateFolder.id, "OwnerNote", false, aliceCookie);
    expect(createdByOwner.parentId).toBe(privateFolder.id);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/nodes/${secretFolder.id}/access`,
          payload: { mode: "public_read" },
          headers: { cookie: aliceCookie },
        })
      ).statusCode,
    ).toBe(200);
  });
});
