import type { OpenVaultResponse } from "@diamomd/shared/vaults";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodeContent, nodes } from "../../db/schema.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE nodes CASCADE`);
});

const open = (name: string) => app.inject({ method: "POST", url: "/vaults/open", payload: { name } });

async function openOk(name: string) {
  const response = await open(name);
  expect(response.statusCode).toBe(200);
  return response.json<OpenVaultResponse>();
}

const allNodes = () => app.db.select().from(nodes);
const allContent = () => app.db.select().from(nodeContent);

describe("POST /vaults/open", () => {
  it("creates a new vault with null parentId and null ownerId, without node_content", async () => {
    const vault = await openOk("my-vault");

    expect(vault).toMatchObject({ displayName: "my-vault", created: true });
    const rows = await allNodes();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: vault.id, ownerId: null, parentId: null, extension: "md" });
    expect(await allContent()).toHaveLength(0);
  });

  it("returns the existing vault with the same id and created = false", async () => {
    const first = await openOk("my-vault");

    const second = await openOk("my-vault");

    expect(second).toEqual({ id: first.id, displayName: "my-vault", created: false });
    expect(await allNodes()).toHaveLength(1);
  });

  it("treats names differing only by case as the same vault and keeps first spelling", async () => {
    const first = await openOk("MyVault");

    const second = await openOk("myvault");

    expect(second).toEqual({ id: first.id, displayName: "MyVault", created: false });
    expect(await allNodes()).toHaveLength(1);
  });

  it("accepts percent-encoded accents and spaces and returns decoded displayName", async () => {
    const vault = await openOk("caf%C3%A9%20notes");

    expect(vault).toMatchObject({ displayName: "café notes", created: true });
    const rows = await allNodes();
    expect(rows[0]).toMatchObject({ id: vault.id, displayName: "café notes", name: "café notes" });
  });

  it.each(["", "a/b", "vault.md"])("rejects invalid vault name %j with 400 and creates nothing", async (name) => {
    const response = await open(name);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: "FST_ERR_VALIDATION" });
    expect(await allNodes()).toHaveLength(0);
  });
});
