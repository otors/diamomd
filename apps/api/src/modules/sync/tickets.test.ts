import { afterEach, describe, expect, it, vi } from "vitest";
import { SyncTicketStore } from "./tickets.js";

const NOTE = "11111111-1111-4111-8111-111111111111";
const OTHER_NOTE = "22222222-2222-4222-8222-222222222222";

afterEach(() => {
  vi.useRealTimers();
});

describe("SyncTicketStore", () => {
  it("accepts a ticket once, for the note it was issued for", () => {
    const store = new SyncTicketStore();
    const { ticket } = store.issue(NOTE);

    expect(store.consume(ticket, NOTE)).toBe(true);
    expect(store.consume(ticket, NOTE)).toBe(false);
  });

  it("refuses a ticket for another note, and uses it up", () => {
    const store = new SyncTicketStore();
    const { ticket } = store.issue(NOTE);

    expect(store.consume(ticket, OTHER_NOTE)).toBe(false);
    expect(store.consume(ticket, NOTE)).toBe(false);
  });

  it("refuses an unknown ticket", () => {
    const store = new SyncTicketStore();
    store.issue(NOTE);

    expect(store.consume("not-a-ticket", NOTE)).toBe(false);
  });

  it("refuses a ticket once it has expired", () => {
    vi.useFakeTimers();
    const store = new SyncTicketStore({ ttlMs: 1000 });
    const early = store.issue(NOTE);
    const late = store.issue(NOTE);

    vi.advanceTimersByTime(999);
    expect(store.consume(early.ticket, NOTE)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(store.consume(late.ticket, NOTE)).toBe(false);
  });

  it("reports when a ticket expires", () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    const store = new SyncTicketStore({ ttlMs: 30_000 });

    expect(store.issue(NOTE).expiresAt).toEqual(new Date("2026-01-01T00:00:30Z"));
  });

  it("issues a different ticket every time", () => {
    const store = new SyncTicketStore();
    const tickets = new Set(Array.from({ length: 100 }, () => store.issue(NOTE).ticket));

    expect(tickets.size).toBe(100);
  });

  it("forgets expired tickets when it issues new ones", () => {
    vi.useFakeTimers();
    const store = new SyncTicketStore({ ttlMs: 1000 });
    store.issue(NOTE);
    store.issue(NOTE);

    vi.advanceTimersByTime(1000);
    store.issue(NOTE);

    expect(store.size).toBe(1);
  });
});
