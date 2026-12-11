import {
  SECRET_MAX_ATTEMPTS_PER_IP,
  SECRET_WINDOW_MS_PER_IP,
  SECRET_WINDOW_MS_PER_NODE,
  SECRET_WINDOW_MS_PER_NODE_IP,
  type AccessMode,
  type VaultNode,
} from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { UnlockLimiter } from "../access/unlock-limiter.js";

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

describe("POST /api/nodes/:nodeId/unlock rate limiting & concurrency", () => {
  let fakeNow = 1_000_000;
  const limiter = new UnlockLimiter({ now: () => fakeNow, maxEntries: 5, maxConcurrent: 1 });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ trustProxy: 2, unlockLimiter: limiter });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
  });

  it(
    "locks out after 10 wrong attempts per node+IP, rejects even right secret during lockout, and resets after 15m",
    { timeout: 30_000 },
    async () => {
      const aliceCookie = await signUp(app, "Alice");
      const nodeA = await createNode(app, null, "NodeA", false, aliceCookie);
      const nodeB = await createNode(app, null, "NodeB", false, aliceCookie);
      await setMode(app, nodeA.id, "private", aliceCookie);
      await setMode(app, nodeB.id, "private", aliceCookie);
      await setSecret(app, nodeA.id, "read", "secret-node-a", aliceCookie);
      await setSecret(app, nodeB.id, "read", "secret-node-b", aliceCookie);

      const ip1Headers = { "x-forwarded-for": "192.0.2.1, 203.0.113.1, 10.0.0.1" };
      const ip2Headers = { "x-forwarded-for": "192.0.2.1, 203.0.113.2, 10.0.0.1" };

      for (let i = 0; i < 10; i++) {
        const res = await app.inject({
          method: "POST",
          url: `/api/nodes/${nodeA.id}/unlock`,
          payload: { secret: "wrong-secret" },
          headers: ip1Headers,
        });
        expect(res.statusCode).toBe(401);
        expect(res.json<{ remainingAttempts: number }>().remainingAttempts).toBe(9 - i);
      }

      // 11th attempt (even with the RIGHT secret!) is 429 with Retry-After and skips argon2.
      const verifySpy = vi.spyOn(app.password, "verify");
      const lockedRes = await app.inject({
        method: "POST",
        url: `/api/nodes/${nodeA.id}/unlock`,
        payload: { secret: "secret-node-a" },
        headers: ip1Headers,
      });
      expect(lockedRes.statusCode).toBe(429);
      expect(Number(lockedRes.headers["retry-after"])).toBeGreaterThan(0);
      expect(verifySpy).not.toHaveBeenCalled();
      verifySpy.mockRestore();

      // Different IP on same node is NOT blocked; same IP on nodeB is NOT blocked.
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/nodes/${nodeA.id}/unlock`,
            payload: { secret: "secret-node-a" },
            headers: ip2Headers,
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/nodes/${nodeB.id}/unlock`,
            payload: { secret: "secret-node-b" },
            headers: ip1Headers,
          })
        ).statusCode,
      ).toBe(200);

      // Missing nodeId also locks out with identical 429.
      const missingId = "66666666-6666-4666-8666-666666666666";
      for (let i = 0; i < 10; i++) {
        expect(
          (
            await app.inject({
              method: "POST",
              url: `/api/nodes/${missingId}/unlock`,
              payload: { secret: "wrong" },
              headers: ip1Headers,
            })
          ).statusCode,
        ).toBe(401);
      }
      const missingLocked = await app.inject({
        method: "POST",
        url: `/api/nodes/${missingId}/unlock`,
        payload: { secret: "wrong" },
        headers: ip1Headers,
      });
      expect(missingLocked.statusCode).toBe(429);
      expect(missingLocked.headers["retry-after"]).toBe(lockedRes.headers["retry-after"]);

      // Advance past 15-minute window: nodeA unlocks again.
      fakeNow += SECRET_WINDOW_MS_PER_NODE_IP + 1;
      const recovered = await app.inject({
        method: "POST",
        url: `/api/nodes/${nodeA.id}/unlock`,
        payload: { secret: "secret-node-a" },
        headers: ip1Headers,
      });
      expect(recovered.statusCode).toBe(200);
    },
  );

  it(
    "enforces the global per-node 50/hour limit across IPs, bounds memory, and caps concurrency",
    { timeout: 30_000 },
    async () => {
      const aliceCookie = await signUp(app, "Alice");
      const node = await createNode(app, null, "GlobalLimited", false, aliceCookie);
      await setMode(app, node.id, "private", aliceCookie);
      await setSecret(app, node.id, "read", "secret-global", aliceCookie);

      // Speed up the 50-attempt + memory-bound loops while still exercising the full HTTP route & limiter.
      const fastVerify = vi.spyOn(app.password, "verify").mockResolvedValue(false);

      // 5 distinct IPs * 10 errors = 50 errors -> 6th IP gets 429 on that node.
      for (let ipIdx = 1; ipIdx <= 5; ipIdx++) {
        for (let attempt = 0; attempt < 10; attempt++) {
          const res = await app.inject({
            method: "POST",
            url: `/api/nodes/${node.id}/unlock`,
            payload: { secret: "wrong", level: "read" },
            headers: { "x-forwarded-for": `192.0.2.1, 198.51.100.${ipIdx}, 10.0.0.1` },
          });
          expect(res.statusCode).toBe(401);
        }
      }
      fastVerify.mockRestore();
      const globalBlocked = await app.inject({
        method: "POST",
        url: `/api/nodes/${node.id}/unlock`,
        payload: { secret: "secret-global" },
        headers: { "x-forwarded-for": "192.0.2.1, 198.51.100.99, 10.0.0.1" },
      });
      expect(globalBlocked.statusCode).toBe(429);

      fakeNow += SECRET_WINDOW_MS_PER_NODE + 1;
      expect(
        (
          await app.inject({
            method: "POST",
            url: `/api/nodes/${node.id}/unlock`,
            payload: { secret: "secret-global" },
            headers: { "x-forwarded-for": "192.0.2.1, 198.51.100.99, 10.0.0.1" },
          })
        ).statusCode,
      ).toBe(200);

      // Bounded memory: sending more random nodeIds than maxEntries (5) keeps map sizes <= 5.
      const fastVerifyMem = vi.spyOn(app.password, "verify").mockResolvedValue(false);
      for (let i = 1; i <= 8; i++) {
        await app.inject({
          method: "POST",
          url: `/api/nodes/00000000-0000-4000-8000-${String(i).padStart(12, "0")}/unlock`,
          payload: { secret: "wrong", level: "read" },
          headers: { "x-forwarded-for": `192.0.2.1, 203.0.113.${i}, 10.0.0.1` },
        });
      }
      fastVerifyMem.mockRestore();
      expect(limiter.nodeIpSize).toBeLessThanOrEqual(5);
      expect(limiter.nodeSize).toBeLessThanOrEqual(5);

      // Concurrency guard: 2nd simultaneous verification returns 503 without queuing.
      const originalVerify = app.password.verify.bind(app.password);
      let releaseFirst!: () => void;
      const firstInFlight = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      let firstEntered!: () => void;
      const enteredPromise = new Promise<void>((resolve) => {
        firstEntered = resolve;
      });
      const spy = vi.spyOn(app.password, "verify").mockImplementationOnce(async (secret, hash) => {
        firstEntered();
        await firstInFlight;
        return originalVerify(secret, hash);
      });

      const p1 = app.inject({
        method: "POST",
        url: `/api/nodes/${node.id}/unlock`,
        payload: { secret: "secret-global" },
        headers: { "x-forwarded-for": "192.0.2.1, 203.0.113.200, 10.0.0.1" },
      });
      await enteredPromise;

      const busyRes = await app.inject({
        method: "POST",
        url: `/api/nodes/${node.id}/unlock`,
        payload: { secret: "secret-global" },
        headers: { "x-forwarded-for": "192.0.2.1, 203.0.113.201, 10.0.0.1" },
      });
      expect(busyRes.statusCode).toBe(503);
      expect(busyRes.headers["retry-after"]).toBe("1");

      releaseFirst();
      expect((await p1).statusCode).toBe(200);
      spy.mockRestore();
    },
  );
});

describe("UnlockLimiter per-IP limit and protected eviction", () => {
  it("blocks an IP after SECRET_MAX_ATTEMPTS_PER_IP across random nodeIds without evicting target lockouts", () => {
    let fakeNow = 10_000_000;
    const limiter = new UnlockLimiter({ now: () => fakeNow, maxEntries: 5 });
    const attackerIp = "203.0.113.77";
    const targetNode = "11111111-1111-4111-8111-111111111111";

    // Lock out targetNode for attackerIp (10 failures).
    for (let i = 0; i < 10; i++) {
      expect(limiter.check(targetNode, attackerIp)).toEqual({ allowed: true });
      limiter.recordFailure(targetNode, attackerIp);
    }
    expect(limiter.check(targetNode, attackerIp).allowed).toBe(false);

    // Flood 2000 random nodeIds from the same IP:
    // - targetNode stays locked out (never evicted by LRU)
    // - after 100 total errors (10 on target + 90 on random), the IP itself is locked out (429)
    // - memory stays bounded at <= 5 entries.
    for (let i = 0; i < 2000; i++) {
      const randomNode = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
      const status = limiter.check(randomNode, attackerIp);
      if (i < SECRET_MAX_ATTEMPTS_PER_IP - 10) {
        expect(status).toEqual({ allowed: true });
        limiter.recordFailure(randomNode, attackerIp);
      } else {
        expect(status.allowed).toBe(false);
      }
    }

    expect(limiter.check(targetNode, attackerIp).allowed).toBe(false);
    expect(limiter.check("99999999-9999-4999-8999-999999999999", attackerIp).allowed).toBe(false);
    expect(limiter.nodeIpSize).toBeLessThanOrEqual(5);
    expect(limiter.nodeSize).toBeLessThanOrEqual(5);
    expect(limiter.ipSize).toBeLessThanOrEqual(5);

    // After 1 hour, the per-IP lockout expires.
    fakeNow += SECRET_WINDOW_MS_PER_IP + 1;
    expect(limiter.check("99999999-9999-4999-8999-999999999999", attackerIp)).toEqual({ allowed: true });
  });

  it("refuses new entries with 429 when the table is full of locked-out entries instead of evicting them", () => {
    const limiter = new UnlockLimiter({ now: () => 1_000_000, maxEntries: 3 });
    const ips = ["198.51.100.1", "198.51.100.2", "198.51.100.3"];

    // Fill all 3 slots in nodeIpCounters and ipCounters with locked-out entries.
    for (const [idx, ip] of ips.entries()) {
      const nodeId = `00000000-0000-4000-8000-00000000000${idx + 1}`;
      for (let attempt = 0; attempt < 10; attempt++) {
        limiter.recordFailure(nodeId, ip);
      }
      expect(limiter.check(nodeId, ip).allowed).toBe(false);
    }

    // A brand-new (nodeId, ip) is refused (429) because no protected entry may be evicted.
    const freshCheck = limiter.check("00000000-0000-4000-8000-000000000099", "198.51.100.99");
    expect(freshCheck.allowed).toBe(false);

    // All 3 original locked-out entries remain locked out.
    for (const [idx, ip] of ips.entries()) {
      const nodeId = `00000000-0000-4000-8000-00000000000${idx + 1}`;
      expect(limiter.check(nodeId, ip).allowed).toBe(false);
    }
    expect(limiter.nodeIpSize).toBe(3);
  });
});
