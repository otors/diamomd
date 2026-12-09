import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GEM_ADJECTIVES } from "@/lib/collab/gem-adjectives";
import { GEM_NAMES } from "@/lib/collab/gem-names";
import { GEM_ICONS, getGemIcon } from "./gems";

describe("GEM_ICONS registry and getGemIcon", () => {
  it("registers a dedicated icon for every gem in GEM_NAMES and no extra icons", () => {
    const iconIds = new Set<string>(GEM_ICONS.map((entry) => entry.id));
    const gemIds = new Set<string>(GEM_NAMES.map((name) => name.toLowerCase()));

    expect(GEM_NAMES).toHaveLength(25);
    expect(GEM_ICONS).toHaveLength(25);
    expect(iconIds).toEqual(gemIds);

    for (const gemName of GEM_NAMES) {
      expect(getGemIcon(`Swift ${gemName}`).id).toBe(gemName.toLowerCase());
    }
  });

  it("ignores all adjectives in GEM_ADJECTIVES and optional #N suffixes", () => {
    for (const gem of ["Diamond", "Topaz", "Garnet"] as const) {
      const expectedId = gem.toLowerCase();
      for (const adjective of GEM_ADJECTIVES) {
        expect(getGemIcon(`${adjective} ${gem}`).id).toBe(expectedId);
        expect(getGemIcon(`${adjective} ${gem} #2`).id).toBe(expectedId);
      }
    }
  });

  it("uses exact gem word matching rather than substring matching", () => {
    // Unknown compound words should fall back cleanly instead of substring-matching "ruby"/"onyx".
    expect(getGemIcon("Wild RubyStone").id).not.toBe("ruby");
    expect(getGemIcon("Swift Diamond").id).toBe("diamond");
  });

  it("falls back deterministically for unknown names without throwing", () => {
    const first = getGemIcon("Happy Bear");
    const second = getGemIcon("Happy Bear");
    const withSpaces = getGemIcon("  Happy Bear  ");

    expect(first.id).toBe(second.id);
    expect(first.id).toBe(withSpaces.id);
    expect(GEM_ICONS.some((entry) => entry.id === first.id)).toBe(true);
  });

  it("renders all 25 icons with viewBox 0 0 24 24 and distinct markup", () => {
    const markups = new Set<string>();

    for (const { id, Icon } of GEM_ICONS) {
      const html = renderToStaticMarkup(createElement(Icon, { size: 16, "aria-hidden": true }));
      expect(html, `icon ${id} should render an <svg>`).toContain("<svg");
      expect(html, `icon ${id} should use viewBox 0 0 24 24`).toContain('viewBox="0 0 24 24"');

      // Strip <title>...</title> to compare the geometric <path> markup itself.
      const pathOnly = html.replace(/<title>.*?<\/title>/, "");
      expect(markups.has(pathOnly), `icon ${id} has duplicate geometry`).toBe(false);
      markups.add(pathOnly);
    }

    expect(markups.size).toBe(25);
  });
});
