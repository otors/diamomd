import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await app.db.execute(sql`TRUNCATE users CASCADE`);
});

const validSignUp = { email: "alice@example.com", username: "Alice", name: "Alice", password: "abcdefg1" };

const signUp = (payload: Record<string, unknown>) =>
  app.inject({ method: "POST", url: "/auth/sign-up/email", payload });

async function expectError(payload: Record<string, unknown>, status: number, code: string) {
  const response = await signUp(payload);
  expect(response.statusCode).toBe(status);
  expect(response.json<{ code: string }>().code).toBe(code);
}

describe("POST /auth/sign-up/email", () => {
  it("creates the user, keeps the typed casing for display and signs them in", async () => {
    const response = await signUp(validSignUp);

    expect(response.statusCode).toBe(200);
    expect(response.json<{ user: { username: string; displayUsername: string } }>().user).toMatchObject({
      username: "alice",
      displayUsername: "Alice",
    });
    expect(String(response.headers["set-cookie"])).toMatch(/session_token=/);
  });

  it("rejects a duplicate email", async () => {
    await signUp(validSignUp);
    await expectError({ ...validSignUp, username: "someone-else" }, 422, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL");
  });

  it.each(["alice", "ALICE", "aLiCe"])("rejects %j when Alice is taken", async (taken) => {
    await signUp(validSignUp);
    await expectError(
      { ...validSignUp, email: "other@example.com", username: taken },
      400,
      "USERNAME_IS_ALREADY_TAKEN",
    );
  });

  it.each(["-alice", "alice-", "a--b", "a_b", "a.b"])("rejects the invalid username %j", async (username) => {
    await expectError({ ...validSignUp, username }, 400, "INVALID_USERNAME");
  });

  it("rejects a username longer than 39 characters", async () => {
    await expectError({ ...validSignUp, username: "a".repeat(40) }, 400, "USERNAME_TOO_LONG");
  });

  it.each(["abcdefgh", "ABCDEFG1", "a".repeat(14)])("rejects the weak password %j", async (password) => {
    await expectError({ ...validSignUp, password }, 400, "PASSWORD_TOO_WEAK");
  });

  it("accepts a long password without a number", async () => {
    const response = await signUp({ ...validSignUp, password: "a".repeat(15) });
    expect(response.statusCode).toBe(200);
  });

  it("accepts a display username that differs only in casing", async () => {
    const response = await signUp({ ...validSignUp, username: "alice", displayUsername: "ALICE" });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ user: { displayUsername: string } }>().user.displayUsername).toBe("ALICE");
  });

  it("rejects a display username that is a different name", async () => {
    await expectError({ ...validSignUp, displayUsername: "Bob" }, 400, "INVALID_DISPLAY_USERNAME");
  });
});

describe("signed-in account changes", () => {
  async function signedInCookie() {
    const response = await signUp(validSignUp);
    expect(response.statusCode).toBe(200);
    return String(response.headers["set-cookie"]).split(";")[0] ?? "";
  }

  const post = (url: string, cookie: string, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url, headers: { cookie }, payload });

  it("rejects changing the display username", async () => {
    const cookie = await signedInCookie();
    const response = await post("/auth/update-user", cookie, { displayUsername: "Bob" });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ code: string }>().code).toBe("DISPLAY_USERNAME_IS_IMMUTABLE");
  });

  it("applies the password rules when changing the password", async () => {
    const cookie = await signedInCookie();
    const response = await post("/auth/change-password", cookie, {
      currentPassword: validSignUp.password,
      newPassword: "abcdefgh",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ code: string }>().code).toBe("PASSWORD_TOO_WEAK");
  });
});

describe("POST /auth/is-username-available", () => {
  const isAvailable = async (username: string) => {
    const response = await app.inject({ method: "POST", url: "/auth/is-username-available", payload: { username } });
    expect(response.statusCode).toBe(200);
    return response.json<{ available: boolean }>().available;
  };

  it("reports a free username as available", async () => {
    expect(await isAvailable("alice")).toBe(true);
  });

  it.each(["alice", "ALICE", "aLiCe"])("reports %j as taken when Alice exists", async (username) => {
    await signUp(validSignUp);
    expect(await isAvailable(username)).toBe(false);
  });
});
