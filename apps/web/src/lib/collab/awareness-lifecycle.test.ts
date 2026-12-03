import { describe, expect, it, vi } from "vitest";
import { bindAwarenessLifecycle } from "./awareness-lifecycle.js";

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
