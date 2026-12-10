import type { AccessMode, SecretLevel, VaultNode } from "@diamomd/shared/vaults";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeSecrets } from "../../db/schema.js";
import { resolveAccess } from "../access/resolve.js";
import { loadAccessChain } from "../access/service.js";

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
  const cookie = String(response.headers["set-cookie"]).split(";")[0]!;
  return { id: response.json<{ user: { id: string } }>().user.id, cookie };
}

async function privateTreasure(cookie: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId: null, name: "Work", isFolder: true },
    headers: { cookie },
  });
  const id = response.json<VaultNode>().id;
  await app.inject({
    method: "PUT",
    url: `/api/nodes/${id}/access`,
    payload: { mode: "private" },
    headers: { cookie },
  });
  return id;
}

const setMode = (nodeId: string, mode: AccessMode, cookie: string) =>
  app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access`, payload: { mode }, headers: { cookie } });

const setSecret = (nodeId: string, level: SecretLevel, secret: string, cookie?: string) =>
  app.inject({
    method: "PUT",
    url: `/api/nodes/${nodeId}/access/secrets/${level}`,
    payload: { secret },
    headers: cookie ? { cookie } : {},
  });

const removeSecret = (nodeId: string, level: SecretLevel, cookie?: string) =>
  app.inject({
    method: "DELETE",
    url: `/api/nodes/${nodeId}/access/secrets/${level}`,
    headers: cookie ? { cookie } : {},
  });

async function stored(nodeId: string, level: SecretLevel) {
  const [row] = await app.db
    .select()
    .from(nodeSecrets)
    .where(and(eq(nodeSecrets.nodeId, nodeId), eq(nodeSecrets.level, level)));
  return row;
}

async function anonymousLevelWith(nodeId: string, level: SecretLevel, secretId: string) {
  const chain = await loadAccessChain(app.db, nodeId);
  return resolveAccess({ userId: null, grants: [{ nodeId, level, secretId }] }, chain!).level;
}

describe("PUT /nodes/:nodeId/access/secrets/:level", () => {
  it("stores the secret hashed and returns nothing", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    const response = await setSecret(treasure, "read", "open sesame", alice.cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe("");
    const row = await stored(treasure, "read");
    expect(row?.hash).not.toContain("open sesame");
    expect(await app.password.verify("open sesame", row!.hash)).toBe(true);
  });

  it("ends the grants made with the old secret when it's replaced", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "write", "first secret", alice.cookie);
    const before = (await stored(treasure, "write"))!;

    expect(await anonymousLevelWith(treasure, "write", before.secretId)).toBe("write");

    expect((await setSecret(treasure, "write", "second secret", alice.cookie)).statusCode).toBe(204);

    const after = (await stored(treasure, "write"))!;
    expect(after.secretId).not.toBe(before.secretId);
    expect(await app.password.verify("second secret", after.hash)).toBe(true);
    expect(await anonymousLevelWith(treasure, "write", before.secretId)).toBe("none");
    expect(await anonymousLevelWith(treasure, "write", after.secretId)).toBe("write");
  });

  it("refuses a secret identical to the other level's", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "read", "same secret", alice.cookie);

    const response = await setSecret(treasure, "write", "same secret", alice.cookie);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "SECRET_CONFLICT" });
    expect(await stored(treasure, "write")).toBeUndefined();
  });

  it("lets the owner set the same text again on the same level", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "read", "same secret", alice.cookie);

    expect((await setSecret(treasure, "read", "same secret", alice.cookie)).statusCode).toBe(204);
  });

  it("needs the node's own access mode", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await app.inject({ method: "DELETE", url: `/api/nodes/${treasure}/access`, headers: { cookie: alice.cookie } });

    const response = await setSecret(treasure, "read", "open sesame", alice.cookie);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "SECRET_CONFLICT" });
  });

  it.each([
    ["too short", "a".repeat(7)],
    ["too long", "a".repeat(129)],
  ])("refuses a secret that is %s", async (_case, secret) => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    expect((await setSecret(treasure, "read", secret, alice.cookie)).statusCode).toBe(400);
  });

  it("takes only the read-write secret on a public read-only node", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setMode(treasure, "public_read", alice.cookie);

    const readOnly = await setSecret(treasure, "read", "read secret", alice.cookie);

    expect(readOnly.statusCode).toBe(409);
    expect(readOnly.json()).toMatchObject({ error: "SECRET_CONFLICT" });
    expect((await setSecret(treasure, "write", "write secret", alice.cookie)).statusCode).toBe(204);
    expect(await stored(treasure, "read")).toBeUndefined();
    expect(await stored(treasure, "write")).toBeDefined();
  });

  it("takes no secret on a public read-write node", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setMode(treasure, "public_write", alice.cookie);

    expect((await setSecret(treasure, "read", "read secret", alice.cookie)).statusCode).toBe(409);
    expect((await setSecret(treasure, "write", "write secret", alice.cookie)).statusCode).toBe(409);
    expect(await stored(treasure, "read")).toBeUndefined();
    expect(await stored(treasure, "write")).toBeUndefined();
  });

  it("keeps a read-only secret through a switch to public read-only, and still lets the owner remove it", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "read", "read secret", alice.cookie);

    await setMode(treasure, "public_read", alice.cookie);

    expect(await stored(treasure, "read")).toBeDefined();
    expect((await removeSecret(treasure, "read", alice.cookie)).statusCode).toBe(204);
    expect(await stored(treasure, "read")).toBeUndefined();
  });
});

describe("DELETE /nodes/:nodeId/access/secrets/:level", () => {
  it("removes only that level's secret and ends its grants", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "read", "read secret", alice.cookie);
    await setSecret(treasure, "write", "write secret", alice.cookie);
    const { secretId } = (await stored(treasure, "write"))!;

    expect((await removeSecret(treasure, "write", alice.cookie)).statusCode).toBe(204);

    expect(await stored(treasure, "write")).toBeUndefined();
    expect(await stored(treasure, "read")).toBeDefined();
    expect(await anonymousLevelWith(treasure, "write", secretId)).toBe("none");
  });

  it("treats removing a missing secret as done", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    expect((await removeSecret(treasure, "read", alice.cookie)).statusCode).toBe(204);
  });

  it("goes away with the node's access mode", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);
    await setSecret(treasure, "read", "open sesame", alice.cookie);

    await app.inject({ method: "DELETE", url: `/api/nodes/${treasure}/access`, headers: { cookie: alice.cookie } });

    expect(await stored(treasure, "read")).toBeUndefined();
  });
});

describe("who may change secrets", () => {
  it("asks anonymous visitors to sign in", async () => {
    const alice = await signUp("Alice");
    const treasure = await privateTreasure(alice.cookie);

    expect((await setSecret(treasure, "read", "open sesame")).statusCode).toBe(401);
    expect((await removeSecret(treasure, "read")).statusCode).toBe(401);
  });

  it("refuses a non-owner who can see the node, and hides it from one who can't", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const treasure = await privateTreasure(alice.cookie);

    expect((await setSecret(treasure, "read", "open sesame", bob.cookie)).statusCode).toBe(404);
    expect((await removeSecret(treasure, "read", bob.cookie)).statusCode).toBe(404);

    await app.inject({
      method: "PUT",
      url: `/api/nodes/${treasure}/access`,
      payload: { mode: "public_read" },
      headers: { cookie: alice.cookie },
    });

    expect((await setSecret(treasure, "read", "open sesame", bob.cookie)).statusCode).toBe(403);
    expect((await removeSecret(treasure, "read", bob.cookie)).statusCode).toBe(403);
    expect(await app.db.select().from(nodeSecrets)).toEqual([]);
  });

  it("answers Not Found for anonymous notes", async () => {
    const alice = await signUp("Alice");
    const opened = await app.inject({ method: "POST", url: "/api/notes/anonymous/open", payload: { path: "x/y" } });
    const anonymousNote = opened.json<{ id: string }>().id;

    expect((await setSecret(anonymousNote, "read", "open sesame", alice.cookie)).statusCode).toBe(404);
    expect((await removeSecret(anonymousNote, "read", alice.cookie)).statusCode).toBe(404);
  });
});
