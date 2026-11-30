import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_STRONG_LENGTH,
  USERNAME_MAX_LENGTH,
  normalizeUsername,
  passwordChecks,
  passwordSchema,
  signUpSchema,
  usernameSchema,
} from "./index.js";

describe("passwordChecks", () => {
  it.each([
    ["", { strongLength: false, minLength: false, number: false, lowercase: false }],
    ["abc1", { strongLength: false, minLength: false, number: true, lowercase: true }],
    ["ABCDEFGH", { strongLength: false, minLength: true, number: false, lowercase: false }],
    ["abcdefg1", { strongLength: false, minLength: true, number: true, lowercase: true }],
    ["A".repeat(PASSWORD_STRONG_LENGTH), { strongLength: true, minLength: true, number: false, lowercase: false }],
  ])("reports which rules %j meets", (input, expected) => {
    expect(passwordChecks(input)).toEqual(expected);
  });
});

function firstMessage(schema: typeof usernameSchema | typeof passwordSchema, input: string) {
  const result = schema.safeParse(input);
  expect(result.success, `"${input}" should be rejected`).toBe(false);
  return result.error?.issues[0]?.message;
}

describe("usernameSchema", () => {
  it.each(["a", "alice", "Alice", "a-b", "a-b-c", "user123", "123", "a".repeat(USERNAME_MAX_LENGTH)])(
    "accepts %j",
    (input) => {
      expect(usernameSchema.safeParse(input).success).toBe(true);
    },
  );

  it.each([
    ["", /choose a username/i],
    ["a".repeat(USERNAME_MAX_LENGTH + 1), /at most/],
    ["a_b", /letters, numbers and hyphens/],
    ["a.b", /letters, numbers and hyphens/],
    ["...", /letters, numbers and hyphens/],
    ["a b", /letters, numbers and hyphens/],
    [" alice", /letters, numbers and hyphens/],
    ["josé", /letters, numbers and hyphens/],
    ["a/b", /letters, numbers and hyphens/],
    ["-alice", /start with a hyphen/],
    ["alice-", /end with a hyphen/],
    ["a--b", /two hyphens/],
  ])("rejects %j", (input, message) => {
    expect(firstMessage(usernameSchema, input)).toMatch(message);
  });
});

describe("normalizeUsername", () => {
  it("maps every casing of a name to the same key", () => {
    expect(new Set(["Alice", "alice", "ALICE", "aLiCe"].map(normalizeUsername))).toEqual(new Set(["alice"]));
  });
});

describe("passwordSchema", () => {
  it.each(["abcdefg1", "1abcdefg", "ABCDEFg1", "a".repeat(PASSWORD_STRONG_LENGTH), "A".repeat(PASSWORD_STRONG_LENGTH)])(
    "accepts %j",
    (input) => {
      expect(passwordSchema.safeParse(input).success).toBe(true);
    },
  );

  it.each([
    ["abcdef1", /at least 8/],
    ["abcdefgh", /number and a lowercase/],
    ["ABCDEFG1", /number and a lowercase/],
    ["12345678", /number and a lowercase/],
    ["a".repeat(PASSWORD_STRONG_LENGTH - 1), /number and a lowercase/],
    ["a".repeat(PASSWORD_MAX_LENGTH + 1), /at most/],
  ])("rejects %j", (input, message) => {
    expect(firstMessage(passwordSchema, input)).toMatch(message);
  });
});

describe("signUpSchema", () => {
  const valid = { email: "a@example.com", username: "alice", password: "abcdefg1" };

  it("accepts a valid sign-up", () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["email", { ...valid, email: "not-an-email" }],
    ["username", { ...valid, username: "a--b" }],
    ["password", { ...valid, password: "abcdefgh" }],
  ])("reports the %s field", (field, input) => {
    const result = signUpSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(new Set(result.error?.issues.map((i) => i.path[0]))).toEqual(new Set([field]));
  });
});
