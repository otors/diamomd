import { afterEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import {
  createOnlineUsersStore,
  DEFAULT_DISPLAY_NAME,
  getDisplayName,
  getOnlineUsers,
  type AwarenessSource,
} from "./online-users.js";

let roomCounter = 0;

function nextRoomName(): string {
  roomCounter += 1;
  return `online-users-test-${roomCounter}`;
}

describe("online-users store with real Y.Doc + Awareness", () => {
  const disposables: Array<{ provider: WebsocketProvider; doc: Y.Doc }> = [];

  function createClient(
    room: string,
    clientId?: number,
  ): { doc: Y.Doc; provider: WebsocketProvider; awareness: AwarenessSource } {
    const doc = new Y.Doc();
    if (clientId !== undefined) {
      doc.clientID = clientId;
    }
    const provider = new WebsocketProvider("ws://localhost:1234", room, doc, { connect: false });
    provider.connectBc();
    disposables.push({ provider, doc });
    return { doc, provider, awareness: provider.awareness };
  }

  afterEach(() => {
    while (disposables.length > 0) {
      const item = disposables.pop();
      item?.provider.awareness.setLocalState(null);
      item?.provider.destroy();
      item?.doc.destroy();
    }
  });

  it("handles null or undefined awareness safely", () => {
    const store = createOnlineUsersStore(null);
    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);

    expect(getOnlineUsers(null)).toEqual([]);
    expect(getOnlineUsers(undefined)).toEqual([]);
    expect(store.getSnapshot()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();

    unsubscribe();
  });

  it("orders the local user first, then remote users by clientId", () => {
    const room = nextRoomName();
    const local = createClient(room, 500);
    const peerLow = createClient(room, 10);
    const peerMid = createClient(room, 200);

    local.awareness.setLocalStateField("user", { name: "Local Gem", color: "#dc2626" });
    peerLow.awareness.setLocalStateField("user", { name: "Peer Low", color: "#1d4ed8" });
    peerMid.awareness.setLocalStateField("user", { name: "Peer Mid", color: "#047857" });

    const users = getOnlineUsers(local.awareness);
    expect(users).toEqual([
      { clientId: 500, name: "Local Gem", color: "#dc2626", isLocal: true },
      { clientId: 10, name: "Peer Low", color: "#1d4ed8", isLocal: false },
      { clientId: 200, name: "Peer Mid", color: "#047857", isLocal: false },
    ]);
  });

  it("notifies subscribers when a user joins, updates, or leaves", () => {
    const room = nextRoomName();
    const local = createClient(room, 1);

    local.awareness.setLocalStateField("user", { name: "Alice", color: "#dc2626" });

    const store = createOnlineUsersStore(local.awareness);
    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);

    expect(store.getSnapshot()).toEqual([{ clientId: 1, name: "Alice", color: "#dc2626", isLocal: true }]);

    // Remote user joins.
    const remote = createClient(room, 2);
    remote.awareness.setLocalStateField("user", { name: "Bob", color: "#1d4ed8" });

    expect(onChange).toHaveBeenCalled();
    expect(store.getSnapshot()).toEqual([
      { clientId: 1, name: "Alice", color: "#dc2626", isLocal: true },
      { clientId: 2, name: "Bob", color: "#1d4ed8", isLocal: false },
    ]);

    const callsAfterJoin = onChange.mock.calls.length;

    // Remote user updates name/color.
    remote.awareness.setLocalStateField("user", { name: "Bobby", color: "#047857" });

    expect(onChange.mock.calls.length).toBeGreaterThan(callsAfterJoin);
    expect(store.getSnapshot()).toEqual([
      { clientId: 1, name: "Alice", color: "#dc2626", isLocal: true },
      { clientId: 2, name: "Bobby", color: "#047857", isLocal: false },
    ]);

    const callsAfterUpdate = onChange.mock.calls.length;

    // Remote user leaves.
    remote.awareness.setLocalState(null);

    expect(onChange.mock.calls.length).toBeGreaterThan(callsAfterUpdate);
    expect(store.getSnapshot()).toEqual([{ clientId: 1, name: "Alice", color: "#dc2626", isLocal: true }]);

    unsubscribe();
  });

  it("keeps a referentially stable snapshot when non-user fields change", () => {
    const room = nextRoomName();
    const local = createClient(room, 1);
    local.awareness.setLocalStateField("user", { name: "Alice", color: "#dc2626" });

    const store = createOnlineUsersStore(local.awareness);
    const initialSnapshot = store.getSnapshot();

    local.awareness.setLocalStateField("cursor", { anchor: 3, head: 3 });

    expect(store.getSnapshot()).toBe(initialSnapshot);
  });

  it("handles empty or missing user state without throwing and uses placeholder name", () => {
    const room = nextRoomName();
    const local = createClient(room, 1);
    const remoteEmpty = createClient(room, 2);

    // Local client has an empty state object (no `user` field yet).
    local.awareness.setLocalState({});
    // Remote client has an empty `user` name.
    remoteEmpty.awareness.setLocalStateField("user", { name: "   " });

    const users = getOnlineUsers(local.awareness);
    expect(users).toHaveLength(2);
    expect(users[0]).toMatchObject({ clientId: 1, name: DEFAULT_DISPLAY_NAME, isLocal: true });
    expect(users[0].color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(users[1]).toMatchObject({ clientId: 2, name: DEFAULT_DISPLAY_NAME, isLocal: false });
    expect(users[1].color).toMatch(/^#[0-9a-f]{6}$/i);

    // Clearing local state removes the local client cleanly.
    local.awareness.setLocalState(null);
    expect(getOnlineUsers(local.awareness)).toHaveLength(1);
    expect(getOnlineUsers(local.awareness)[0].clientId).toBe(2);
  });

  it("keeps one entry per awareness clientId (one avatar per tab)", () => {
    const room = nextRoomName();
    const tab1 = createClient(room, 10);
    const tab2 = createClient(room, 20);

    tab1.awareness.setLocalStateField("user", { name: "Same Name", color: "#dc2626" });
    tab2.awareness.setLocalStateField("user", { name: "Same Name", color: "#dc2626" });

    expect(getOnlineUsers(tab1.awareness)).toEqual([
      { clientId: 10, name: "Same Name", color: "#dc2626", isLocal: true },
      { clientId: 20, name: "Same Name", color: "#dc2626", isLocal: false },
    ]);
  });

  it("stops receiving awareness updates after unsubscribe (cleanup on unmount)", () => {
    const room = nextRoomName();
    const local = createClient(room, 1);
    const store = createOnlineUsersStore(local.awareness);
    const onChange = vi.fn();

    const unsubscribe = store.subscribe(onChange);
    local.awareness.setLocalStateField("user", { name: "Alice", color: "#dc2626" });
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    local.awareness.setLocalStateField("user", { name: "Alice Updated", color: "#1d4ed8" });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("resolves display names with placeholder fallback", () => {
    expect(getDisplayName("Ruby")).toBe("Ruby");
    expect(getDisplayName("  Ruby  ")).toBe("Ruby");
    expect(getDisplayName("")).toBe(DEFAULT_DISPLAY_NAME);
    expect(getDisplayName("   ")).toBe(DEFAULT_DISPLAY_NAME);
    expect(getDisplayName(null)).toBe(DEFAULT_DISPLAY_NAME);
    expect(getDisplayName(undefined)).toBe(DEFAULT_DISPLAY_NAME);
    expect(getDisplayName(123)).toBe(DEFAULT_DISPLAY_NAME);
  });
});
