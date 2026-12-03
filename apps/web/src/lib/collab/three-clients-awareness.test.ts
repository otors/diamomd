import { afterEach, describe, expect, it, vi } from "vitest";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { colorFromId } from "./user-identity.js";

vi.hoisted(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
});

const OUTDATED_TIMEOUT_MS = 30_000;
const CHECK_INTERVAL_MS = 3_000;

function createRoomClient(room: string, id: string, name: string, cursorIndex: number) {
  const doc = new Y.Doc();
  const ytext = doc.getText("content");
  const provider = new WebsocketProvider("ws://localhost:1234", room, doc, { connect: false });
  provider.connectBc();

  const { color, colorLight } = colorFromId(id);
  const pos = Y.createRelativePositionFromTypeIndex(ytext, cursorIndex);
  provider.awareness.setLocalStateField("user", { name, color, colorLight });
  provider.awareness.setLocalStateField("cursor", { anchor: pos, head: pos });

  return { doc, provider, user: { name, color, colorLight }, cursor: { anchor: pos, head: pos } };
}

describe("3-client awareness integration", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("syncs 3 clients with distinct colors and removes them on clean exit and abrupt drop", async () => {
    // A paleta fixa tem 10 cores, então IDs arbitrários podem colidir pelo hash;
    // usamos 3 IDs que mapeiam para índices distintos nesta paleta.
    const clients = [
      createRoomClient("room-three-clients", "user-1", "Anônimo 0001", 0),
      createRoomClient("room-three-clients", "user-2", "Anônimo 0002", 0),
      createRoomClient("room-three-clients", "user-3", "Anônimo 0003", 0),
    ];

    const [clientA, clientB, clientC] = clients;

    await vi.advanceTimersByTimeAsync(20);

    // 1. Cada cliente enxerga os outros 2 com name, color, colorLight e cursor.
    for (const current of clients) {
      const states = current.provider.awareness.getStates();
      expect(states.size).toBe(3);

      for (const peer of clients) {
        const state = states.get(peer.doc.clientID) as
          { user?: typeof peer.user; cursor?: typeof peer.cursor } | undefined;
        expect(state?.user).toEqual(peer.user);
        expect(state?.cursor).toEqual(peer.cursor);
      }
    }

    // 2. As cores dos 3 clientes são distintas.
    const distinctColors = new Set(clients.map((c) => c.user.color));
    expect(distinctColors.size).toBe(3);

    // 3. Saída limpa: clientC chama setLocalState(null) e os outros 2 deixam de vê-lo.
    clientC.provider.awareness.setLocalState(null);
    await vi.advanceTimersByTimeAsync(20);

    expect(clientA.provider.awareness.getStates().has(clientC.doc.clientID)).toBe(false);
    expect(clientB.provider.awareness.getStates().has(clientC.doc.clientID)).toBe(false);
    expect(clientA.provider.awareness.getStates().has(clientB.doc.clientID)).toBe(true);
    expect(clientB.provider.awareness.getStates().has(clientA.doc.clientID)).toBe(true);

    // 4. Queda abrupta: clientB para de enviar updates sem fechar limpo; clientA remove por timeout.
    clientB.provider.awareness.off("update", clientB.provider._awarenessUpdateHandler);

    const stepMs = 1000;
    let elapsedMs = 0;
    while (
      clientA.provider.awareness.getStates().has(clientB.doc.clientID) &&
      elapsedMs < OUTDATED_TIMEOUT_MS + 10_000
    ) {
      await vi.advanceTimersByTimeAsync(stepMs);
      elapsedMs += stepMs;
    }

    console.info(
      `[three-clients-awareness] clientB removed after abrupt drop in ${elapsedMs}ms (outdatedTimeout=${OUTDATED_TIMEOUT_MS}ms, checkInterval=${CHECK_INTERVAL_MS}ms)`,
    );

    expect(clientA.provider.awareness.getStates().has(clientB.doc.clientID)).toBe(false);
    expect(elapsedMs).toBeGreaterThanOrEqual(OUTDATED_TIMEOUT_MS);
    expect(elapsedMs).toBeLessThanOrEqual(OUTDATED_TIMEOUT_MS + CHECK_INTERVAL_MS);

    for (const { provider, doc } of clients) {
      provider.destroy();
      doc.destroy();
    }
  });
});
