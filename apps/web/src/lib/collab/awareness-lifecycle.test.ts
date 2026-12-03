import { describe, expect, it, vi } from "vitest";
import { bindAwarenessLifecycle, resolveDuplicateUserIdentity } from "./awareness-lifecycle.js";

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
  it("re-rolls colliding name and color only when a peer with a smaller clientID holds them", () => {
    const setLocalStateField = vi.fn();
    const states = new Map<number, Record<string, unknown>>([
      [10, { user: { name: "Swift Diamond", color: "#e11d48", colorLight: "#e11d4838" } }],
      [20, { user: { name: "Swift Diamond", color: "#e11d48", colorLight: "#e11d4838" } }],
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
    expect(updatedUser.color).not.toBe("#e11d48");
    expect(updatedUser.colorLight).toBe(`${updatedUser.color}38`);
  });
});
