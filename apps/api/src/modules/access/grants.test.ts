import type { VaultNode } from "@diamomd/shared/vaults";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeSecrets } from "../../db/schema.js";
import { signGrant, verifyGrant } from "./grants.js";
import { getNodeAccess } from "./service.js";
import type { SecretGrant } from "./types.js";

const GRANT: SecretGrant = {
  nodeId: "11111111-1111-4111-8111-111111111111",
  level: "write",
  secretId: "22222222-2222-4222-8222-222222222222",
};

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("signGrant / verifyGrant", () => {
  it("round-trips a grant", () => {
    expect(verifyGrant(signGrant(GRANT))).toEqual(GRANT);
  });

  it("refuses a grant whose payload was changed", () => {
    const [, signature] = signGrant(GRANT).split(".");
    const raised = encode({ ...GRANT, nodeId: "33333333-3333-4333-8333-333333333333" });

    expect(verifyGrant(`${raised}.${signature}`)).toBeNull();
  });

  it("refuses a grant whose signature was changed", () => {
    const [payload, signature] = signGrant(GRANT).split(".");
    const flipped = (signature![0] === "A" ? "B" : "A") + signature!.slice(1);

    expect(verifyGrant(`${payload}.${flipped}`)).toBeNull();
  });

  it.each([
    ["empty", ""],
    ["one part", "abc"],
    ["three parts", "a.b.c"],
    ["not base64 json", "%%%.%%%"],
  ])("refuses a malformed token (%s)", (_case, token) => {
    expect(verifyGrant(token)).toBeNull();
  });
});

describe("a signed grant after its secret changes", () => {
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

  it("stops giving access once the secret is replaced", async () => {
    const signUp = await app.inject({
      method: "POST",
      url: "/auth/sign-up/email",
      payload: { email: "alice@example.com", username: "Alice", name: "Alice", password: "abcdefg1" },
    });
    const headers = { cookie: String(signUp.headers["set-cookie"]).split(";")[0]! };
    const created = await app.inject({
      method: "POST",
      url: "/nodes",
      payload: { parentId: null, name: "Work", isFolder: true },
      headers,
    });
    const nodeId = created.json<VaultNode>().id;
    await app.inject({ method: "PUT", url: `/nodes/${nodeId}/access`, payload: { mode: "private" }, headers });
    const setSecret = (secret: string) =>
      app.inject({ method: "PUT", url: `/nodes/${nodeId}/access/secrets/read`, payload: { secret }, headers });

    await setSecret("first secret");
    const [row] = await app.db
      .select({ secretId: nodeSecrets.secretId })
      .from(nodeSecrets)
      .where(and(eq(nodeSecrets.nodeId, nodeId), eq(nodeSecrets.level, "read")));
    const token = signGrant({ nodeId, level: "read", secretId: row!.secretId });

    expect((await getNodeAccess(app.db, nodeId, null, [verifyGrant(token)!]))?.level).toBe("read");

    await setSecret("second secret");

    expect((await getNodeAccess(app.db, nodeId, null, [verifyGrant(token)!]))?.level).toBe("none");
  });
});
