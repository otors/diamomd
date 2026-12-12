import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTreasurePath, unlockByNodeId, unlockByPath } from "./secret-unlock-api.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("secret-unlock-api", () => {
  it("resolveTreasurePath returns null on 404, locked on 200 locked, and node+access on 200 ok", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "NODE_NOT_FOUND", message: "No owned node" }), { status: 404 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "locked" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "ok",
            node: {
              id: "11111111-1111-4111-8111-111111111111",
              name: "doc",
              displayName: "Doc",
              extension: "md",
              parentId: "22222222-2222-4222-8222-222222222222",
              isFolder: false,
            },
            access: { level: "read", isOwner: false, canRaiseWithSecret: true },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    expect(await resolveTreasurePath("alice", "Work", "Missing")).toBeNull();
    expect(await resolveTreasurePath("alice", "Work", "Secret/Doc")).toEqual({ status: "locked" });
    expect(await resolveTreasurePath("alice", "Work", "Doc")).toMatchObject({
      status: "ok",
      access: { level: "read", isOwner: false, canRaiseWithSecret: true },
    });
  });

  it("unlockByPath treats 401 INVALID_SECRET as invalid (never session expired), 429 as rate_limited, and 503/network as unavailable", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: "INVALID_SECRET", message: "The secret is incorrect.", remainingAttempts: 2 }),
          {
            status: 401,
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "RATE_LIMITED", message: "Too many", retryAfterSeconds: 45 }), {
          status: 429,
          headers: { "retry-after": "45" },
        }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "TOO_BUSY", message: "Busy" }), { status: 503 }))
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ level: "read" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await unlockByPath({ username: "alice", treasure: "Work", path: "Secret", secret: "wrong" })).toEqual({
      status: "invalid",
      remainingAttempts: 2,
    });
    expect(await unlockByPath({ username: "alice", treasure: "Work", path: "Secret", secret: "wrong" })).toEqual({
      status: "rate_limited",
      retryAfterSeconds: 45,
    });
    expect(await unlockByPath({ username: "alice", treasure: "Work", path: "Secret", secret: "wrong" })).toEqual({
      status: "unavailable",
    });
    expect(await unlockByPath({ username: "alice", treasure: "Work", path: "Secret", secret: "wrong" })).toEqual({
      status: "unavailable",
    });
    expect(await unlockByPath({ username: "alice", treasure: "Work", path: "Secret", secret: "right" })).toEqual({
      status: "ok",
      data: { level: "read" },
    });
  });

  it("unlockByNodeId sends level write in POST /api/nodes/:nodeId/unlock body", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ level: "write" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await unlockByNodeId({
      nodeId: "11111111-1111-4111-8111-111111111111",
      secret: "edit-secret",
      level: "write",
    });
    expect(res).toEqual({ status: "ok", data: { level: "write" } });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/nodes/11111111-1111-4111-8111-111111111111/unlock",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ secret: "edit-secret", level: "write" }),
      }),
    );
  });
});
