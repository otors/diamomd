import path from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const webRoot = path.resolve(import.meta.dirname, "..");

let server: ViteDevServer;
let baseUrl: string;

beforeAll(async () => {
  server = await createServer({
    root: webRoot,
    configFile: path.join(webRoot, "vite.config.ts"),
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
  });
  await server.listen();

  const address = server.httpServer?.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected Vite dev server to listen on a TCP port");
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await server?.close();
});

describe("A6 noindex configuration", () => {
  it("serves X-Robots-Tag and meta robots noindex on note routes", async () => {
    const response = await fetch(`${baseUrl}/a/teste123`);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")?.toLowerCase()).toContain("noindex");
    expect(html).toContain('<meta name="robots" content="noindex"');
  });

  // O fallback da SPA devolve index.html com status 200 para qualquer path; portanto,
  // este fetch valida o HTML e os headers servidos para rotas desconhecidas, não o notFoundComponent React.
  it("serves X-Robots-Tag and meta robots noindex on unknown routes (Not Found fallback)", async () => {
    const response = await fetch(`${baseUrl}/rota-que-nao-existe`);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")?.toLowerCase()).toContain("noindex");
    expect(html).toContain('<meta name="robots" content="noindex"');
  });

  it("serves robots.txt allowing crawling without Disallow paths or Sitemap", async () => {
    const response = await fetch(`${baseUrl}/robots.txt`);
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain("Allow: /");
    expect(body).not.toMatch(/^\s*disallow\s*:\s*\S+/im);
    expect(body.toLowerCase()).not.toContain("sitemap");
  });

  it("does not serve a valid XML sitemap at /sitemap.xml", async () => {
    const response = await fetch(`${baseUrl}/sitemap.xml`);
    const body = await response.text();

    expect(response.headers.get("content-type") ?? "").not.toMatch(/xml/i);
    expect(body).not.toMatch(/<(urlset|sitemapindex)\b/i);
  });
});
