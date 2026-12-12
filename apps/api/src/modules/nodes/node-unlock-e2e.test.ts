import { SECRET_WINDOW_MS_PER_NODE_IP, type VaultNode } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { buildApp } from "../../app.js";
import { UnlockLimiter } from "../access/unlock-limiter.js";

function cookiePair(setCookieHeader: string | null): string {
  if (!setCookieHeader) throw new Error("Expected set-cookie header");
  return setCookieHeader.split(";")[0]!;
}

async function wsRejectDetails(url: string, cookie?: string) {
  return new Promise<{ code: number; reason: string }>((resolve, reject) => {
    const socket = new WebSocket(url, cookie ? { headers: { cookie } } : undefined);
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString() }));
    socket.on("error", reject);
  });
}

describe("P6 end-to-end secret unlock over real HTTP and WebSocket", () => {
  let fakeNow = 1_000_000;
  const limiter = new UnlockLimiter({ now: () => fakeNow });
  let app: Awaited<ReturnType<typeof buildApp>>;
  let baseUrl: string;
  let syncUrl: string;
  const clients: { doc: Y.Doc; provider: WebsocketProvider }[] = [];

  beforeAll(async () => {
    app = await buildApp({ trustProxy: 1, unlockLimiter: limiter });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    if (address === null || typeof address === "string") throw new Error("Expected TCP address");
    baseUrl = `http://127.0.0.1:${address.port}/api`;
    syncUrl = `ws://127.0.0.1:${address.port}/api/sync`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
  });

  afterEach(() => {
    for (const { doc, provider } of clients.splice(0)) {
      provider.destroy();
      doc.destroy();
    }
  });

  it(
    "covers lockout -> recovery -> cookie grant -> child inheritance -> sibling isolation -> read vs write sync -> secret rotation/removal",
    { timeout: 30_000 },
    async () => {
      // 1. Setup Alice's treasure, a secret folder with child note, and an unrelated sibling secret folder.
      const signUpRes = await fetch(`${baseUrl}/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "alice@example.com", username: "Alice", name: "Alice", password: "abcdefg1" }),
      });
      expect(signUpRes.status).toBe(200);
      const aliceCookie = cookiePair(signUpRes.headers.get("set-cookie"));

      const create = async (parentId: string | null, name: string, isFolder: boolean) => {
        const res = await fetch(`${baseUrl}/nodes`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: aliceCookie },
          body: JSON.stringify({ parentId, name, isFolder }),
        });
        expect(res.status).toBe(200);
        return (await res.json()) as VaultNode;
      };

      const treasure = await create(null, "Work", true);
      const folderA = await create(treasure.id, "FolderA", true);
      const childA = await create(folderA.id, "ChildA", false);
      const folderB = await create(treasure.id, "FolderB", true);
      const childB = await create(folderB.id, "ChildB", false);

      for (const id of [folderA.id, folderB.id]) {
        expect(
          (
            await fetch(`${baseUrl}/nodes/${id}/access`, {
              method: "PUT",
              headers: { "content-type": "application/json", cookie: aliceCookie },
              body: JSON.stringify({ mode: "private" }),
            })
          ).status,
        ).toBe(200);
      }

      expect(
        (
          await fetch(`${baseUrl}/nodes/${folderA.id}/access/secrets/read`, {
            method: "PUT",
            headers: { "content-type": "application/json", cookie: aliceCookie },
            body: JSON.stringify({ secret: "read-secret-A" }),
          })
        ).status,
      ).toBe(204);
      expect(
        (
          await fetch(`${baseUrl}/nodes/${folderA.id}/access/secrets/write`, {
            method: "PUT",
            headers: { "content-type": "application/json", cookie: aliceCookie },
            body: JSON.stringify({ secret: "write-secret-A" }),
          })
        ).status,
      ).toBe(204);
      expect(
        (
          await fetch(`${baseUrl}/nodes/${folderB.id}/access/secrets/read`, {
            method: "PUT",
            headers: { "content-type": "application/json", cookie: aliceCookie },
            body: JSON.stringify({ secret: "read-secret-B" }),
          })
        ).status,
      ).toBe(204);

      // 2. 10 wrong attempts -> 429 with Retry-After; even right secret gets 429 during lockout.
      const visitorIp = { "x-forwarded-for": "198.51.100.42" };
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${baseUrl}/users/Alice/treasures/Work/unlock`, {
          method: "POST",
          headers: { "content-type": "application/json", ...visitorIp },
          body: JSON.stringify({ secret: "wrong-secret", path: "FolderA/ChildA" }),
        });
        expect(res.status).toBe(401);
      }

      const lockedRightSecret = await fetch(`${baseUrl}/users/Alice/treasures/Work/unlock`, {
        method: "POST",
        headers: { "content-type": "application/json", ...visitorIp },
        body: JSON.stringify({ secret: "read-secret-A", path: "FolderA/ChildA" }),
      });
      expect(lockedRightSecret.status).toBe(429);
      expect(Number(lockedRightSecret.headers.get("retry-after"))).toBeGreaterThan(0);

      // 3. After window, right read secret succeeds and sets grant cookie.
      fakeNow += SECRET_WINDOW_MS_PER_NODE_IP + 1;
      const readUnlockRes = await fetch(`${baseUrl}/users/Alice/treasures/Work/unlock`, {
        method: "POST",
        headers: { "content-type": "application/json", ...visitorIp },
        body: JSON.stringify({ secret: "read-secret-A", path: "FolderA/ChildA" }),
      });
      expect(readUnlockRes.status).toBe(200);
      expect(await readUnlockRes.json()).toEqual({ level: "read" });
      const readCookie = cookiePair(readUnlockRes.headers.get("set-cookie"));

      // 4. Read grant opens folderA and childA (read-only sync), but NOT sibling folderB/childB.
      expect((await fetch(`${baseUrl}/notes/${childA.id}`, { headers: { cookie: readCookie } })).status).toBe(200);
      expect((await fetch(`${baseUrl}/notes/${childB.id}`, { headers: { cookie: readCookie } })).status).toBe(404);
      expect(
        await (
          await fetch(`${baseUrl}/users/Alice/treasures/Work/resolve?path=FolderB/ChildB`, {
            headers: { cookie: readCookie },
          })
        ).json(),
      ).toEqual({ status: "locked" });

      expect(
        (await fetch(`${baseUrl}/notes/${childA.id}/sync-ticket`, { method: "POST", headers: { cookie: readCookie } }))
          .status,
      ).toBe(200);
      expect(
        (await fetch(`${baseUrl}/notes/${childB.id}/sync-ticket`, { method: "POST", headers: { cookie: readCookie } }))
          .status,
      ).toBe(404);
      expect(
        await wsRejectDetails(`${syncUrl}/${childB.id}?ticket=${app.syncTickets.issue(childB.id).ticket}`, readCookie),
      ).toEqual({ code: 4404, reason: "note_not_found" });

      // 5. Unlock with write secret -> sync-ticket & real WebSocket sync work.
      const writeUnlockRes = await fetch(`${baseUrl}/users/Alice/treasures/Work/unlock`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: readCookie, ...visitorIp },
        body: JSON.stringify({ secret: "write-secret-A", path: "FolderA/ChildA" }),
      });
      expect(writeUnlockRes.status).toBe(200);
      expect(await writeUnlockRes.json()).toEqual({ level: "write" });
      const writeCookie = cookiePair(writeUnlockRes.headers.get("set-cookie"));

      const ticketRes = await fetch(`${baseUrl}/notes/${childA.id}/sync-ticket`, {
        method: "POST",
        headers: { cookie: writeCookie },
      });
      expect(ticketRes.status).toBe(200);
      const { ticket } = (await ticketRes.json()) as { ticket: string };

      const doc = new Y.Doc();
      const SocketWithCookie = class extends WebSocket {
        constructor(url: string, protocols?: string | string[]) {
          super(url, protocols, { headers: { cookie: writeCookie } });
        }
      };
      const provider = new WebsocketProvider(syncUrl, childA.id, doc, {
        params: { ticket },
        WebSocketPolyfill: SocketWithCookie as unknown as typeof globalThis.WebSocket,
        disableBc: true,
      });
      clients.push({ doc, provider });
      await new Promise<void>((resolve) => {
        if (provider.synced) return resolve();
        provider.on("sync", (synced) => synced && resolve());
      });
      doc.getText("content").insert(0, "e2e unlocked edit");
      await new Promise((r) => setTimeout(r, 100));
      provider.destroy();
      doc.destroy();

      // 6. Owner rotates write secret & removes read secret -> old cookie stops working across all routes.
      expect(
        (
          await fetch(`${baseUrl}/nodes/${folderA.id}/access/secrets/write`, {
            method: "PUT",
            headers: { "content-type": "application/json", cookie: aliceCookie },
            body: JSON.stringify({ secret: "rotated-write-secret" }),
          })
        ).status,
      ).toBe(204);
      expect(
        (
          await fetch(`${baseUrl}/nodes/${folderA.id}/access/secrets/read`, {
            method: "DELETE",
            headers: { cookie: aliceCookie },
          })
        ).status,
      ).toBe(204);

      expect((await fetch(`${baseUrl}/notes/${childA.id}`, { headers: { cookie: writeCookie } })).status).toBe(404);
      expect((await fetch(`${baseUrl}/vaults/${treasure.id}/nodes`, { headers: { cookie: writeCookie } })).status).toBe(
        200,
      );
      const listAfter = (await (
        await fetch(`${baseUrl}/vaults/${treasure.id}/nodes`, { headers: { cookie: writeCookie } })
      ).json()) as { nodes: VaultNode[] };
      expect(listAfter.nodes).toEqual([]);
      expect(
        (await fetch(`${baseUrl}/notes/${childA.id}/sync-ticket`, { method: "POST", headers: { cookie: writeCookie } }))
          .status,
      ).toBe(404);
      expect(
        await (
          await fetch(`${baseUrl}/users/Alice/treasures/Work/resolve?path=FolderA/ChildA`, {
            headers: { cookie: writeCookie },
          })
        ).json(),
      ).toEqual({ status: "locked" });
      expect(
        await wsRejectDetails(`${syncUrl}/${childA.id}?ticket=${app.syncTickets.issue(childA.id).ticket}`, writeCookie),
      ).toEqual({ code: 4404, reason: "note_not_found" });
    },
  );
});
