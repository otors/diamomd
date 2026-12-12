import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownPreview } from "./markdown-preview";

function renderPreview(value: string, externalEmbedsEnabled = true): string {
  return renderToStaticMarkup(createElement(MarkdownPreview, { value, externalEmbedsEnabled }));
}

describe("MarkdownPreview HTML & embed sanitization", () => {
  it("renders safe inline and block HTML elements", () => {
    const html = renderPreview(
      "<details open><summary>More</summary><p>Press <kbd>Ctrl</kbd> + <u>U</u></p></details>",
    );

    expect(html).toContain("<details");
    expect(html).toContain("<summary>More</summary>");
    expect(html).toContain("<kbd>Ctrl</kbd>");
    expect(html).toContain("<u>U</u>");
  });

  it("strips dangerous XSS vectors (scripts, event handlers, styles, javascript: URLs)", () => {
    const html = renderPreview(
      [
        "<script>alert(1)</script>",
        "<style>body{display:none}</style>",
        '<img src="https://example.com/a.png" onerror="alert(1)" />',
        '<a href="javascript:alert(1)">bad</a>',
        '<div onclick="alert(1)">safe text</div>',
      ].join("\n"),
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<style");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("safe text");
  });

  it("renders trusted https iframes with sandbox and strict-origin-when-cross-origin when enabled", () => {
    const html = renderPreview('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Video"></iframe>', true);

    expect(html).toContain("<iframe");
    expect(html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ"');
    expect(html).toContain(
      'sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"',
    );
    expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"');
  });

  it("normalizes YouTube watch, short, and youtu.be URLs into embed URLs", () => {
    const watchHtml = renderPreview('<iframe src="https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"></iframe>', true);
    const shortHtml = renderPreview('<iframe src="https://youtu.be/dQw4w9WgXcQ?t=15"></iframe>', true);
    const shortsHtml = renderPreview('<iframe src="https://www.youtube.com/shorts/abc123xyz"></iframe>', true);

    expect(watchHtml).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42"');
    expect(shortHtml).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=15"');
    expect(shortsHtml).toContain('src="https://www.youtube.com/embed/abc123xyz"');
  });

  it("renders a safe placeholder when external embeds are disabled", () => {
    const html = renderPreview(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Video"></iframe>',
      false,
    );

    expect(html).not.toContain("<iframe");
    expect(html).toContain("External embed (www.youtube.com)");
    expect(html).toContain("Load embed");
  });

  it("requires confirmation placeholder for untrusted https domains", () => {
    const html = renderPreview('<iframe src="https://unknown.example.com/widget"></iframe>', true);

    expect(html).not.toContain("<iframe");
    expect(html).toContain("External embed (unknown.example.com)");
    expect(html).toContain("Load embed");
  });

  it("blocks non-https or invalid iframe URLs", () => {
    const httpHtml = renderPreview('<iframe src="http://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>', true);
    const jsHtml = renderPreview('<iframe src="javascript:alert(1)"></iframe>', true);

    expect(httpHtml).not.toContain("<iframe");
    expect(httpHtml).toContain("Blocked unsafe embed");
    expect(jsHtml).not.toContain("<iframe");
    expect(jsHtml).toContain("Blocked unsafe embed");
  });
});
