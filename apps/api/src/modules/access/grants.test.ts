import type { AccessMode, SecretLevel, VaultNode } from "@diamomd/shared/vaults";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeSecrets } from "../../db/schema.js";
import {
  extractGrants,
  GRANT_COOKIE_NAME,
  GRANT_COOKIE_SEPARATOR,
  MAX_GRANT_COOKIE_BYTES,
  MAX_GRANTS_PER_COOKIE,
  signGrant,
  verifyGrant,
} from "./grants.js";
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

describe("signed grants against stored secrets", () => {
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

  async function aliceTreasure(mode: AccessMode) {
    const signUp = await app.inject({
      method: "POST",
      url: "/api/auth/sign-up/email",
      payload: { email: "alice@example.com", username: "Alice", name: "Alice", password: "abcdefg1" },
    });
    const headers = { cookie: String(signUp.headers["set-cookie"]).split(";")[0]! };
    const created = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: null, name: "Work", isFolder: true },
      headers,
    });
    const nodeId = created.json<VaultNode>().id;
    await app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access`, payload: { mode }, headers });

    const setSecret = async (level: SecretLevel, secret: string) => {
      const response = await app.inject({
        method: "PUT",
        url: `/api/nodes/${nodeId}/access/secrets/${level}`,
        payload: { secret },
        headers,
      });
      expect(response.statusCode).toBe(204);
    };
    const tokenFor = async (level: SecretLevel) => {
      const [row] = await app.db
        .select({ secretId: nodeSecrets.secretId })
        .from(nodeSecrets)
        .where(and(eq(nodeSecrets.nodeId, nodeId), eq(nodeSecrets.level, level)));
      return signGrant({ nodeId, level, secretId: row!.secretId });
    };
    return { nodeId, setSecret, tokenFor };
  }

  it("stops giving access once the secret is replaced", async () => {
    const { nodeId, setSecret, tokenFor } = await aliceTreasure("private");
    await setSecret("read", "first secret");
    const token = await tokenFor("read");

    expect((await getNodeAccess(app.db, nodeId, null, [verifyGrant(token)!]))?.level).toBe("read");

    await setSecret("read", "second secret");

    expect((await getNodeAccess(app.db, nodeId, null, [verifyGrant(token)!]))?.level).toBe("none");
  });

  it("lets an anonymous holder of the read-write secret write on a public read-only node", async () => {
    const { nodeId, setSecret, tokenFor } = await aliceTreasure("public_read");
    await setSecret("write", "write secret");
    const token = await tokenFor("write");

    expect((await getNodeAccess(app.db, nodeId, null))?.level).toBe("read");
    expect((await getNodeAccess(app.db, nodeId, null, [verifyGrant(token)!]))?.level).toBe("write");
  });

  it("allows POST /api/nodes under a private or public_read parent when holding a valid write grant cookie", async () => {
    const { nodeId: privateFolder, setSecret: setPrivSecret, tokenFor: privTokenFor } = await aliceTreasure("private");
    await setPrivSecret("write", "priv write secret");
    const privWriteToken = await privTokenFor("write");

    const denied = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: privateFolder, name: "Blocked", isFolder: false },
    });
    expect(denied.statusCode).toBe(404);

    const createdPriv = await app.inject({
      method: "POST",
      url: "/api/nodes",
      payload: { parentId: privateFolder, name: "CreatedViaGrant", isFolder: false },
      headers: { cookie: `${GRANT_COOKIE_NAME}=${privWriteToken}` },
    });
    expect(createdPriv.statusCode).toBe(200);
    expect(createdPriv.json<VaultNode>().displayName).toBe("CreatedViaGrant");
  });
});

describe("extractGrants", () => {
  it("parses multiple valid tokens, discards invalid ones, and deduplicates", () => {
    const second: SecretGrant = {
      nodeId: "33333333-3333-4333-8333-333333333333",
      level: "read",
      secretId: "44444444-4444-4444-8444-444444444444",
    };
    const token1 = signGrant(GRANT);
    const token2 = signGrant(second);

    const extracted = extractGrants({
      cookies: {
        [GRANT_COOKIE_NAME]: [token1, "bad.token", token1, token2, ""].join(GRANT_COOKIE_SEPARATOR),
      },
    });
    expect(extracted).toEqual([GRANT, second]);
  });

  it("returns empty when cookie is missing or exceeds max byte size", () => {
    expect(extractGrants({ cookies: {} })).toEqual([]);
    expect(extractGrants({ cookies: { [GRANT_COOKIE_NAME]: "x".repeat(MAX_GRANT_COOKIE_BYTES + 1) } })).toEqual([]);
  });

  it("caps the number of parsed grants per cookie", () => {
    const tokens = Array.from({ length: MAX_GRANTS_PER_COOKIE + 2 }, (_, idx) =>
      signGrant({
        nodeId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
        level: "read",
        secretId: GRANT.secretId,
      }),
    );
    const extracted = extractGrants({ cookies: { [GRANT_COOKIE_NAME]: tokens.join(GRANT_COOKIE_SEPARATOR) } });
    expect(extracted).toHaveLength(MAX_GRANTS_PER_COOKIE);
  });
});

describe("trustProxy", () => {
  it("ignores X-Forwarded-For by default when TRUST_PROXY is false", async () => {
    const app = await buildApp();
    const seenIps: string[] = [];
    app.get("/test-proxy-ip", async (request) => {
      seenIps.push(request.ip);
      return { ip: request.ip };
    });
    await app.ready();

    try {
      await app.inject({ method: "GET", url: "/test-proxy-ip", headers: { "x-forwarded-for": "203.0.113.10" } });
      await app.inject({ method: "GET", url: "/test-proxy-ip", headers: { "x-forwarded-for": "198.51.100.25" } });
      expect(seenIps).toEqual(["127.0.0.1", "127.0.0.1"]);
    } finally {
      await app.close();
    }
  });

  it("resolves each real client IP while ignoring spoofed leftmost hops when trustProxy hop count is set", async () => {
    const app = await buildApp({ trustProxy: 2 });
    const seenIps: string[] = [];
    app.get("/test-proxy-ip", async (request) => {
      seenIps.push(request.ip);
      return { ip: request.ip };
    });
    await app.ready();

    try {
      // Spoofed leftmost IP + real client IP (added by ngrok) + ngrok IP (added by Caddy)
      await app.inject({
        method: "GET",
        url: "/test-proxy-ip",
        headers: { "x-forwarded-for": "192.0.2.99, 203.0.113.10, 10.0.0.5" },
      });
      await app.inject({
        method: "GET",
        url: "/test-proxy-ip",
        headers: { "x-forwarded-for": "192.0.2.99, 198.51.100.25, 10.0.0.5" },
      });
      expect(seenIps).toEqual(["203.0.113.10", "198.51.100.25"]);
    } finally {
      await app.close();
    }
  });
});
