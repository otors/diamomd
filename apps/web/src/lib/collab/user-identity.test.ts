import { afterEach, describe, expect, it, vi } from "vitest";
import {
  colorFromId,
  GEM_ADJECTIVES,
  GEM_NAMES,
  getLocalUser,
  pickUniqueColor,
  pickUniqueGemName,
  randomGemName,
  resetMemorySessionIdentity,
  USER_COLOR_PALETTE,
} from "./user-identity.js";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    api: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  };
}

describe("word lists", () => {
  it("contains 25 unique, single-word ASCII gems and adjectives yielding >= 1,500 combinations", () => {
    expect(GEM_NAMES).toHaveLength(25);
    expect(new Set(GEM_ADJECTIVES).size).toBe(GEM_ADJECTIVES.length);
    expect(new Set(GEM_NAMES).size).toBe(GEM_NAMES.length);
    expect(GEM_ADJECTIVES.length * GEM_NAMES.length).toBeGreaterThanOrEqual(1_500);

    for (const word of [...GEM_ADJECTIVES, ...GEM_NAMES]) {
      expect(word).toMatch(/^[A-Za-z]+$/);
    }

    const originalGems = [
      "Diamond",
      "Amethyst",
      "Sapphire",
      "Emerald",
      "Ruby",
      "Opal",
      "Topaz",
      "Quartz",
      "Tourmaline",
      "Jade",
      "Onyx",
      "Agate",
      "Citrine",
      "Pearl",
    ];
    for (const gem of originalGems) {
      expect(GEM_NAMES).toContain(gem);
    }
  });
});

describe("colorFromId", () => {
  it("returns the same color for the same input", () => {
    const first = colorFromId("user-123");
    const second = colorFromId("user-123");

    expect(first).toEqual(second);
  });

  it("always selects a color from the fixed palette", () => {
    const samples = ["", "a", "user-1", "user-2", "550e8400-e29b-41d4-a716-446655440000", "murilo", "collaborator-99"];

    for (const id of samples) {
      const { color } = colorFromId(id);
      expect(USER_COLOR_PALETTE).toContain(color);
    }
  });

  it("derives colorLight from color with transparency", () => {
    const { color, colorLight } = colorFromId("user-456");

    expect(colorLight.startsWith(color)).toBe(true);
    expect(colorLight).toMatch(/^#[0-9a-f]{8}$/i);
    expect(colorLight).not.toBe(color);
  });
});

describe("pickUniqueGemName", () => {
  it("generates Adjective Gem names deterministically when an RNG is injected", () => {
    const first = pickUniqueGemName(undefined, () => 0);
    const second = pickUniqueGemName(undefined, () => 0);

    expect(first).toBe(`${GEM_ADJECTIVES[0]} ${GEM_NAMES[0]}`);
    expect(second).toBe(first);

    const last = pickUniqueGemName(undefined, () => 0.999999);
    expect(last).toBe(`${GEM_ADJECTIVES[GEM_ADJECTIVES.length - 1]} ${GEM_NAMES[GEM_NAMES.length - 1]}`);
  });

  it("generates random gem-themed names from the word lists", () => {
    const generated = Array.from({ length: 10 }, () => randomGemName());
    for (const name of generated) {
      const [adjective, gem] = name.split(" ");
      expect(GEM_ADJECTIVES).toContain(adjective);
      expect(GEM_NAMES).toContain(gem);
    }
    expect(new Set(generated).size).toBeGreaterThan(1);
  });

  it("avoids already taken names and appends a suffix if all base combinations are taken", () => {
    const allBase = new Set<string>();
    for (const adj of GEM_ADJECTIVES) {
      for (const gem of GEM_NAMES) {
        allBase.add(`${adj} ${gem}`);
      }
    }

    const almostAll = new Set(allBase);
    almostAll.delete("Swift Diamond");
    expect(pickUniqueGemName(almostAll)).toBe("Swift Diamond");

    const fallback = pickUniqueGemName(allBase, () => 0);
    expect(allBase.has(fallback)).toBe(false);
    expect(fallback).toBe(`${GEM_ADJECTIVES[0]} ${GEM_NAMES[0]} #2`);
  });

  it("picks an unused palette color when the preferred color is taken", () => {
    const first = USER_COLOR_PALETTE[0];
    const kept = pickUniqueColor([USER_COLOR_PALETTE[1]], first);
    expect(kept.color).toBe(first);

    const switched = pickUniqueColor([first], first);
    expect(switched.color).not.toBe(first);
    expect(USER_COLOR_PALETTE).toContain(switched.color);
    expect(switched.colorLight).toBe(`${switched.color}38`);
  });
});

describe("tab session persistence (getLocalUser)", () => {
  afterEach(() => {
    resetMemorySessionIdentity();
    vi.unstubAllGlobals();
  });

  it("persists the same name and color in sessionStorage across calls and removes legacy localStorage key", () => {
    const session = createMemoryStorage();
    const local = createMemoryStorage({ "diamond:collab:user-id": "legacy-tracker-id" });
    vi.stubGlobal("sessionStorage", session.api);
    vi.stubGlobal("localStorage", local.api);

    const first = getLocalUser();
    const second = getLocalUser();

    expect(second).toEqual(first);
    expect(session.store.has("diamond:collab:session-user")).toBe(true);
    expect(local.store.has("diamond:collab:user-id")).toBe(false);
  });

  it("reuses a valid identity already stored in sessionStorage", () => {
    const saved = {
      name: "Fearless Quartz",
      color: USER_COLOR_PALETTE[2],
      colorLight: `${USER_COLOR_PALETTE[2]}38`,
    };
    const session = createMemoryStorage({ "diamond:collab:session-user": JSON.stringify(saved) });
    vi.stubGlobal("sessionStorage", session.api);

    expect(getLocalUser()).toEqual(saved);
  });

  it("discards corrupted sessionStorage data and generates a valid new identity", () => {
    const session = createMemoryStorage({ "diamond:collab:session-user": "{broken-json" });
    vi.stubGlobal("sessionStorage", session.api);

    const user = getLocalUser();
    const [adjective, gem] = user.name.split(" ");
    expect(GEM_ADJECTIVES).toContain(adjective);
    expect(GEM_NAMES).toContain(gem);
    expect(USER_COLOR_PALETTE).toContain(user.color);
    expect(JSON.parse(session.store.get("diamond:collab:session-user") ?? "")).toEqual(user);
  });

  it("falls back to in-memory storage when sessionStorage throws", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("storage disabled");
      },
      setItem: () => {
        throw new Error("storage disabled");
      },
      removeItem: () => {
        throw new Error("storage disabled");
      },
    });

    const first = getLocalUser();
    const second = getLocalUser();
    const [adjective, gem] = first.name.split(" ");

    expect(GEM_ADJECTIVES).toContain(adjective);
    expect(GEM_NAMES).toContain(gem);
    expect(USER_COLOR_PALETTE).toContain(first.color);
    expect(first.colorLight.startsWith(first.color)).toBe(true);
    expect(second).toEqual(first);
  });
});
