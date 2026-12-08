import { afterEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { bindAwarenessLifecycle, resolveDuplicateUserIdentity } from "./awareness-lifecycle.js";
import { getLocalUser, resetMemorySessionIdentity, USER_COLOR_PALETTE } from "./user-identity.js";

let roomCounter = 0;

function nextRoom(): string {
  roomCounter += 1;
  return `awareness-lifecycle-test-${roomCounter}`;
}

describe("bindAwarenessLifecycle", () => {
  it("republishes user state only when pageshow is persisted (bfcache)", () => {
    const target = new EventTarget();
    const onRepublish = vi.fn();
    const onClear = vi.fn();

    const unbind = bindAwarenessLifecycle(target, { onRepublish, onClear });

    const normalPageShow = Object.assign(new Event("pageshow"), { persisted: false });
    target.dispatchEvent(normalPageShow);
    expect(onRepublish).not.toHaveBeenCalled();

    const bfcachePageShow = Object.assign(new Event("pageshow"), { persisted: true });
    target.dispatchEvent(bfcachePageShow);
    expect(onRepublish).toHaveBeenCalledTimes(1);

    unbind();
    target.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(onRepublish).toHaveBeenCalledTimes(1);
  });

  it("clears awareness on pagehide and beforeunload and removes listeners on cleanup", () => {
    const target = new EventTarget();
    const onRepublish = vi.fn();
    const onClear = vi.fn();

    const unbind = bindAwarenessLifecycle(target, { onRepublish, onClear });

    target.dispatchEvent(new Event("pagehide"));
    target.dispatchEvent(new Event("beforeunload"));
    expect(onClear).toHaveBeenCalledTimes(2);

    unbind();
    target.dispatchEvent(new Event("pagehide"));
    target.dispatchEvent(new Event("beforeunload"));
    expect(onClear).toHaveBeenCalledTimes(2);
  });
});

describe("resolveDuplicateUserIdentity", () => {
  const disposables: Array<{ provider: WebsocketProvider; doc: Y.Doc }> = [];

  function createClient(room: string, clientId: number) {
    const doc = new Y.Doc();
    doc.clientID = clientId;
    const provider = new WebsocketProvider("ws://localhost:1234", room, doc, { connect: false });
    provider.connectBc();
    disposables.push({ provider, doc });
    return { doc, provider };
  }

  afterEach(() => {
    while (disposables.length > 0) {
      const item = disposables.pop();
      item?.provider.awareness.setLocalState(null);
      item?.provider.destroy();
      item?.doc.destroy();
    }
    resetMemorySessionIdentity();
    vi.unstubAllGlobals();
  });

  it("re-rolls colliding name and color only when a peer with a smaller clientID holds them", () => {
    const setLocalStateField = vi.fn();
    const states = new Map<number, Record<string, unknown>>([
      [10, { user: { name: "Swift Diamond", color: USER_COLOR_PALETTE[0], colorLight: `${USER_COLOR_PALETTE[0]}38` } }],
      [20, { user: { name: "Swift Diamond", color: USER_COLOR_PALETTE[0], colorLight: `${USER_COLOR_PALETTE[0]}38` } }],
    ]);

    // Smaller clientID keeps its name and color.
    resolveDuplicateUserIdentity({
      clientID: 10,
      getStates: () => states,
      getLocalState: () => states.get(10) ?? null,
      setLocalStateField,
    });
    expect(setLocalStateField).not.toHaveBeenCalled();

    // Larger clientID picks a free name and free color.
    resolveDuplicateUserIdentity({
      clientID: 20,
      getStates: () => states,
      getLocalState: () => states.get(20) ?? null,
      setLocalStateField,
    });
    expect(setLocalStateField).toHaveBeenCalledTimes(1);
    const [, updatedUser] = setLocalStateField.mock.calls[0] as [
      string,
      { name: string; color: string; colorLight: string },
    ];
    expect(updatedUser.name).not.toBe("Swift Diamond");
    expect(updatedUser.color).not.toBe(USER_COLOR_PALETTE[0]);
    expect(updatedUser.colorLight).toBe(`${updatedUser.color}38`);
  });

  it("updates sessionStorage when the larger clientID swaps its colliding name", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    const room = nextRoom();
    const peerA = createClient(room, 10);
    const peerB = createClient(room, 20);
    const sharedUser = {
      name: "Fearless Quartz",
      color: USER_COLOR_PALETTE[0],
      colorLight: `${USER_COLOR_PALETTE[0]}38`,
    };

    peerA.provider.awareness.setLocalStateField("user", sharedUser);
    peerB.provider.awareness.setLocalStateField("user", sharedUser);

    resolveDuplicateUserIdentity(peerA.provider.awareness);
    resolveDuplicateUserIdentity(peerB.provider.awareness);

    const userA = peerA.provider.awareness.getLocalState()?.user as { name: string };
    const userB = peerB.provider.awareness.getLocalState()?.user as { name: string; color: string };

    expect(userA.name).toBe("Fearless Quartz");
    expect(userB.name).not.toBe("Fearless Quartz");
    expect(getLocalUser()).toEqual(userB);
  });

  it("resolves 3 simultaneous clients with the same name to 3 distinct names without looping", () => {
    const room = nextRoom();
    const client1 = createClient(room, 10);
    const client2 = createClient(room, 20);
    const client3 = createClient(room, 30);

    const shared = {
      name: "Bright Ruby",
      color: USER_COLOR_PALETTE[1],
      colorLight: `${USER_COLOR_PALETTE[1]}38`,
    };

    const changes = [0, 0, 0];
    const clients = [client1, client2, client3];
    clients.forEach((client, index) => {
      client.provider.awareness.on("change", () => {
        changes[index] += 1;
        resolveDuplicateUserIdentity(client.provider.awareness);
      });
    });

    client1.provider.awareness.setLocalStateField("user", shared);
    client2.provider.awareness.setLocalStateField("user", shared);
    client3.provider.awareness.setLocalStateField("user", shared);

    const names = clients.map((client) => (client.provider.awareness.getLocalState()?.user as { name: string }).name);
    expect(names[0]).toBe("Bright Ruby");
    expect(new Set(names).size).toBe(3);

    // Re-running resolve stabilizes with no further changes.
    const snapshotChanges = [...changes];
    clients.forEach((client) => resolveDuplicateUserIdentity(client.provider.awareness));
    expect(changes).toEqual(snapshotChanges);
  });
});
