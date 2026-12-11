import type { OpenAPIV3 } from "openapi-types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

type Json = Record<string, unknown>;

async function getAsyncApi(headers: Record<string, string> = {}) {
  const response = await app.inject({ method: "GET", url: "/api/docs/asyncapi.json", headers });
  expect(response.statusCode).toBe(200);
  return response.json<Json>();
}

function resolveRef(document: Json, ref: string): unknown {
  return ref
    .replace(/^#\//, "")
    .split("/")
    .reduce<unknown>((node, key) => (node as Json | undefined)?.[key], document);
}

function collectRefs(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(collectRefs);
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) =>
    key === "$ref" && typeof value === "string" ? [value] : collectRefs(value),
  );
}

describe("GET /api/docs/asyncapi.json", () => {
  it("describes the note sync channel, its messages and operations", async () => {
    const document = await getAsyncApi();

    expect(document.asyncapi).toBe("3.1.0");
    const channel = resolveRef(document, "#/channels/noteSync") as Json;
    expect(channel.address).toBe("/api/sync/{id}");
    expect(Object.keys(channel.parameters as Json)).toEqual(["id"]);
    expect(resolveRef(document, "#/channels/noteSync/bindings/ws/query/properties/ticket")).toMatchObject({
      type: "string",
    });
    expect(Object.keys(channel.messages as Json)).toEqual([
      "syncStep1",
      "syncStep2",
      "update",
      "awareness",
      "queryAwareness",
    ]);
    expect(Object.keys(document.operations as Json)).toEqual([
      "receiveSync",
      "sendSync",
      "receiveAwareness",
      "sendAwareness",
      "receiveQueryAwareness",
    ]);
  });

  it("only contains references that resolve", async () => {
    const document = await getAsyncApi();
    const refs = collectRefs(document);

    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(resolveRef(document, ref), ref).toBeDefined();
  });

  it("points its server at the host the document was requested from", async () => {
    const document = await getAsyncApi({ host: "notes.example.com" });

    expect(resolveRef(document, "#/servers/api")).toMatchObject({ host: "notes.example.com", protocol: "ws" });
  });
});

describe("GET /api/docs/openapi.json", () => {
  it("keeps the REST ticket endpoint and leaves the WebSocket to the AsyncAPI document", async () => {
    const response = await app.inject({ method: "GET", url: "/api/docs/openapi.json" });

    expect(response.statusCode).toBe(200);
    const paths = Object.keys(response.json<OpenAPIV3.Document>().paths);
    expect(paths).toContain("/api/notes/{id}/sync-ticket");
    expect(paths).not.toContain("/api/sync/{id}");
    expect(paths).not.toContain("/api/docs/asyncapi.json");
  });
});
