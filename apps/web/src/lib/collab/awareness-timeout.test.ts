import { afterEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";

vi.hoisted(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
});

const OUTDATED_TIMEOUT_MS = 30_000;
const CHECK_INTERVAL_MS = 3_000;

describe("awareness abrupt disconnect timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("measures how long a remote client's awareness state persists after an abrupt drop", async () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const providerA = new WebsocketProvider("ws://localhost:1234", "room-timeout-test", docA, {
      connect: false,
    });
    const providerB = new WebsocketProvider("ws://localhost:1234", "room-timeout-test", docB, {
      connect: false,
    });

    providerA.connectBc();
    providerB.connectBc();

    providerA.awareness.setLocalStateField("user", {
      name: "Anônimo 1234",
      color: "#4f46e5",
      colorLight: "#4f46e538",
    });

    await vi.advanceTimersByTimeAsync(10);
    expect(providerB.awareness.getStates().has(docA.clientID)).toBe(true);

    // Simula queda abrupta: para a renovação/envio de A sem chamar setLocalState(null).
    providerA.awareness.off("update", providerA._awarenessUpdateHandler);

    const stepMs = 1000;
    let elapsedMs = 0;
    while (providerB.awareness.getStates().has(docA.clientID) && elapsedMs < OUTDATED_TIMEOUT_MS + 10_000) {
      await vi.advanceTimersByTimeAsync(stepMs);
      elapsedMs += stepMs;
    }

    console.info(
      `[awareness-timeout] outdatedTimeout=${OUTDATED_TIMEOUT_MS}ms, checkInterval=${CHECK_INTERVAL_MS}ms, remote state removed after=${elapsedMs}ms`,
    );

    expect(providerB.awareness.getStates().has(docA.clientID)).toBe(false);
    expect(elapsedMs).toBeGreaterThanOrEqual(OUTDATED_TIMEOUT_MS);
    expect(elapsedMs).toBeLessThanOrEqual(OUTDATED_TIMEOUT_MS + CHECK_INTERVAL_MS);

    providerA.destroy();
    providerB.destroy();
    docA.destroy();
    docB.destroy();
  });
});
