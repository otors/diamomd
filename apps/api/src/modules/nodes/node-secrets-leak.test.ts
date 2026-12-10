import type { VaultNode } from "@diamomd/shared/vaults";
import type { FastifyBaseLogger } from "fastify";
import { sql } from "drizzle-orm";
import { Writable } from "node:stream";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../app.js";

const SECRET = "leak-canary-7Hq2xZ";
const OTHER_SECRET = "other-canary-Kp4wN9";

const logLines: string[] = [];
const logStream = new Writable({
  write(chunk: Buffer, _encoding, done) {
    logLines.push(chunk.toString());
    done();
  },
});

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ loggerInstance: pino({ level: "trace" }, logStream) as FastifyBaseLogger });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
  logLines.length = 0;
});

it("never puts a secret in a response or a log line", async () => {
  const signUp = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: "alice@example.com", username: "Alice", name: "Alice", password: "abcdefg1" },
  });
  const headers = { cookie: String(signUp.headers["set-cookie"]).split(";")[0]! };
  const created = await app.inject({
    method: "POST",
    url: "/api/nodes",
    payload: { parentId: null, name: "Work", isFolder: true },
    headers,
  });
  const nodeId = created.json<VaultNode>().id;
  await app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access`, payload: { mode: "private" }, headers });
  const put = (level: string, secret: string) =>
    app.inject({ method: "PUT", url: `/api/nodes/${nodeId}/access/secrets/${level}`, payload: { secret }, headers });

  const responses = [
    await put("read", SECRET),
    await put("read", OTHER_SECRET),
    await put("write", SECRET),
    await put("write", OTHER_SECRET),
    await put("read", SECRET.slice(0, 7)),
    await put("read", SECRET.repeat(10)),
    await app.inject({ method: "DELETE", url: `/api/nodes/${nodeId}/access/secrets/read`, headers }),
  ];

  expect(responses.map((response) => response.statusCode)).toEqual([204, 204, 204, 409, 400, 400, 204]);
  expect(logLines.length).toBeGreaterThan(0);
  for (const text of [...responses.map((response) => response.body + JSON.stringify(response.headers)), ...logLines]) {
    expect(text).not.toContain(SECRET.slice(0, 7));
    expect(text).not.toContain(OTHER_SECRET);
  }
});
