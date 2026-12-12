import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermanentSyncError } from "@/app/hooks/use-yjs-room";
import {
  createReconnectDelayTracker,
  RECONNECT_BANNER_DELAY_MS,
  shouldShowReconnecting,
  SyncStatusBannerView,
} from "./sync-status-banner";

function renderBanner(permanentError: PermanentSyncError | null, showReconnecting: boolean, readOnly = false): string {
  return renderToStaticMarkup(createElement(SyncStatusBannerView, { permanentError, showReconnecting, readOnly }));
}

describe("SyncStatusBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders role=alert with access-lost message for forbidden and unauthorized without a close button", () => {
    for (const reason of ["forbidden", "unauthorized"] as const) {
      const html = renderBanner(reason, true);
      expect(html).toContain('role="alert"');
      expect(html).toContain(
        "You no longer have access to this note. The text remains visible, but your changes will not be saved.",
      );
      expect(html).not.toContain("<button");
      expect(html).not.toContain('role="status"');
    }
  });

  it("renders role=alert with not-found message for not_found without a close button", () => {
    const html = renderBanner("not_found", false);
    expect(html).toContain('role="alert"');
    expect(html).toContain("This note no longer exists. The text remains visible, but your changes will not be saved.");
    expect(html).not.toContain("<button");
  });

  it("never activates reconnecting before initialized or when permanentError is set", () => {
    expect(shouldShowReconnecting({ initialized: false, status: "connecting", permanentError: null })).toBe(false);
    expect(shouldShowReconnecting({ initialized: false, status: "disconnected", permanentError: null })).toBe(false);
    expect(shouldShowReconnecting({ initialized: true, status: "connected", permanentError: null })).toBe(false);
    expect(shouldShowReconnecting({ initialized: true, status: "disconnected", permanentError: "forbidden" })).toBe(
      false,
    );
    expect(shouldShowReconnecting({ initialized: true, status: "disconnected", permanentError: null })).toBe(true);
    expect(shouldShowReconnecting({ initialized: true, status: "connecting", permanentError: null })).toBe(true);
  });

  it("delays showing reconnecting, suppresses brief drops, and hides immediately on reconnect", () => {
    const onChange = vi.fn();
    const tracker = createReconnectDelayTracker(onChange);

    // Brief drop shorter than RECONNECT_BANNER_DELAY_MS does not trigger the banner.
    tracker.update(true);
    vi.advanceTimersByTime(RECONNECT_BANNER_DELAY_MS - 1);
    expect(onChange).not.toHaveBeenCalled();
    tracker.update(false);
    vi.advanceTimersByTime(RECONNECT_BANNER_DELAY_MS);
    expect(onChange).not.toHaveBeenCalled();

    // Longer drop shows the banner after the delay, then hides immediately on reconnect.
    tracker.update(true);
    vi.advanceTimersByTime(RECONNECT_BANNER_DELAY_MS);
    expect(onChange).toHaveBeenLastCalledWith(true);

    tracker.update(false);
    expect(onChange).toHaveBeenLastCalledWith(false);
    tracker.dispose();
  });

  it("renders reconnecting banner with role=status and aria-live=polite", () => {
    const html = renderBanner(null, true);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Reconnecting… Your changes will sync once the connection is restored.");
  });

  it("renders nothing when connected and without permanentError", () => {
    expect(renderBanner(null, false)).toBe("");
  });

  it("omits misleading save messages when readOnly is true", () => {
    const reconnecting = renderBanner(null, true, true);
    expect(reconnecting).toContain("Reconnecting… Live updates will resume once the connection is restored.");
    expect(reconnecting).not.toContain("Your changes");

    const notFound = renderBanner("not_found", false, true);
    expect(notFound).toContain("This note no longer exists. The text remains visible.");
    expect(notFound).not.toContain("will not be saved");

    const lost = renderBanner("forbidden", false, true);
    expect(lost).toContain("You no longer have access to this note. The text remains visible.");
    expect(lost).not.toContain("will not be saved");
  });
});
