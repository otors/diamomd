import { describe, expect, it } from "vitest";
import { remoteCursorThemeRules } from "./remote-cursor-theme.js";

describe("remoteCursorThemeRules", () => {
  it("defines a 2px caret with background contrast halo and expanded hover hit area", () => {
    const caret = remoteCursorThemeRules[".cm-ySelectionCaret"];
    expect(caret.width).toBe("2px");
    expect(caret.display).toBe("inline-block");
    expect(caret.boxShadow).toContain("var(--background)");

    const hitArea = remoteCursorThemeRules[".cm-ySelectionCaret::before"];
    expect(hitArea.content).toBe('""');
    expect(hitArea.position).toBe("absolute");
    expect(hitArea.inset).toBe("-4px -8px");
  });

  it("shows a compact dot marker by default and hides it on hover", () => {
    const dot = remoteCursorThemeRules[".cm-ySelectionCaretDot"];
    expect(dot.width).toBe("6px");
    expect(dot.height).toBe("6px");
    expect(dot.backgroundColor).toBe("inherit");
    expect(remoteCursorThemeRules[".cm-ySelectionCaret:hover > .cm-ySelectionCaretDot"].opacity).toBe("0");
  });

  it("keeps the user name label hidden by default and reveals it above the caret on hover", () => {
    const label = remoteCursorThemeRules[".cm-ySelectionInfo"];
    expect(label.top).toBe("auto");
    expect(label.bottom).toBe("100%");
    expect(label.pointerEvents).toBe("none");
    expect(label.whiteSpace).toBe("nowrap");
    expect(label.opacity).toBe("0");
    expect(Number(label.zIndex)).toBeGreaterThanOrEqual(20);
    expect(remoteCursorThemeRules[".cm-ySelectionCaret:hover > .cm-ySelectionInfo"].opacity).toBe("1");
  });
});
