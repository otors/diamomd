import type { UserProfileResponse } from "@diamomd/shared/users";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { nodes, users } from "../../db/schema.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users, nodes CASCADE`);
});

async function signUp(username: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    payload: { email: `${username.toLowerCase()}@example.com`, username, name: username, password: "abcdefg1" },
  });
  expect(response.statusCode).toBe(200);
  const cookie = String(response.headers["set-cookie"]).split(";")[0]!;
  return { id: response.json<{ user: { id: string } }>().user.id, cookie };
}

async function insertFolder(name: string, ownerId: string | null, parentId: string | null = null, createdAt?: Date) {
  const [row] = await app.db
    .insert(nodes)
    .values({ name: name.toLowerCase(), displayName: name, ownerId, parentId, isFolder: true, createdAt })
    .returning({ id: nodes.id });
  return row!.id;
}

const getProfile = (username: string, cookie?: string) =>
  app.inject({ method: "GET", url: `/api/users/${username}`, headers: cookie ? { cookie } : {} });

async function profileOk(username: string, cookie?: string) {
  const response = await getProfile(username, cookie);
  expect(response.statusCode).toBe(200);
  return response.json<UserProfileResponse>();
}

describe("GET /users/:username", () => {
  it("lets the owner create Treasures on their own profile", async () => {
    const alice = await signUp("Alice");
    await insertFolder("Notes", alice.id);

    const profile = await profileOk("alice", alice.cookie);

    expect(profile.user).toEqual({ username: "alice", displayUsername: "Alice" });
    expect(profile.treasures.map((t) => t.displayName)).toEqual(["Notes"]);
    expect(profile.canCreateTreasure).toBe(true);
  });

  it("shows the same Treasures to other users and signed-out visitors, without create rights", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    await insertFolder("Notes", alice.id);

    for (const cookie of [bob.cookie, undefined]) {
      const profile = await profileOk("alice", cookie);
      expect(profile.treasures.map((t) => t.displayName)).toEqual(["Notes"]);
      expect(profile.canCreateTreasure).toBe(false);
    }
  });

  it("lists only the user's top-level folders, newest first", async () => {
    const alice = await signUp("Alice");
    const bob = await signUp("Bob");
    const older = await insertFolder("Older", alice.id, null, new Date("2026-01-01T00:00:00Z"));
    await insertFolder("Newer", alice.id, null, new Date("2026-02-01T00:00:00Z"));
    await insertFolder("Nested", alice.id, older);
    await app.db.insert(nodes).values({ name: "loose", displayName: "loose", ownerId: alice.id });
    await insertFolder("Bob's", bob.id);
    await insertFolder("Anonymous", null);

    const profile = await profileOk("alice");

    expect(profile.treasures.map((t) => t.displayName)).toEqual(["Newer", "Older"]);
    expect(profile.treasures[0]!.createdAt).toBe("2026-02-01T00:00:00.000Z");
  });

  it.each(["ALICE", "aLiCe"])("resolves the username %j in any casing", async (typed) => {
    await signUp("Alice");
    const profile = await profileOk(typed);
    expect(profile.user.username).toBe("alice");
  });

  it("returns 404 for an unknown username and creates nothing", async () => {
    const response = await getProfile("nobody");

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: "USER_NOT_FOUND" });
    expect(await app.db.select().from(users)).toHaveLength(0);
    expect(await app.db.select().from(nodes)).toHaveLength(0);
  });
});
