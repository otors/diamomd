import { describe, expect, it } from "vitest";
import { describeAuthError, describeSignInError } from "./auth-errors.js";

describe("describeAuthError", () => {
  it.each([
    ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", 422, "email", /already exists/],
    ["USER_ALREADY_EXISTS", 422, "email", /already exists/],
    ["INVALID_EMAIL", 400, "email", /valid email/],
    ["USERNAME_IS_ALREADY_TAKEN", 400, "username", /already taken/],
    ["INVALID_USERNAME", 400, "username", /letters, numbers/],
    ["INVALID_DISPLAY_USERNAME", 400, "username", /not valid/],
    ["USERNAME_TOO_LONG", 400, "username", /at most 39/],
    ["PASSWORD_TOO_SHORT", 400, "password", /at least 8/],
    ["PASSWORD_TOO_LONG", 400, "password", /at most 128/],
    ["INVALID_PASSWORD", 400, "password", /password/i],
  ])("puts %s on the %s field", (code, status, field, message) => {
    const described = describeAuthError({ code, status });
    expect(described.field).toBe(field);
    expect(described.message).toMatch(message);
  });

  it("shows the server's reason for a weak password", () => {
    expect(
      describeAuthError({ code: "PASSWORD_TOO_WEAK", status: 400, message: "Needs a number and a lowercase letter." }),
    ).toEqual({ field: "password", message: "Needs a number and a lowercase letter." });
  });

  it("asks the user to wait when rate limited", () => {
    expect(describeAuthError({ status: 429 })).toEqual({ message: expect.stringMatching(/too many attempts/i) });
  });

  it.each([500, 503, 0])("hides server details on status %i", (status) => {
    expect(describeAuthError({ status, message: "Internal authentication error" })).toEqual({
      message: expect.stringMatching(/went wrong on our side/),
    });
  });

  it("falls back to the server message for an unknown client error", () => {
    expect(describeAuthError({ code: "SOMETHING_NEW", status: 400, message: "Something new" })).toEqual({
      message: "Something new",
    });
  });
});

describe("describeSignInError", () => {
  it.each([
    ["INVALID_EMAIL_OR_PASSWORD", 401],
    ["INVALID_USERNAME_OR_PASSWORD", 401],
    ["INVALID_USERNAME", 422],
    ["USERNAME_TOO_LONG", 422],
    ["INVALID_EMAIL", 400],
  ])("does not say which part of the credentials was wrong for %s", (code, status) => {
    expect(describeSignInError({ code, status })).toBe("Incorrect username, email or password.");
  });

  it("asks the user to wait when rate limited", () => {
    expect(describeSignInError({ status: 429 })).toMatch(/too many attempts/i);
  });

  it("hides server details on a server error", () => {
    expect(describeSignInError({ status: 500, message: "Internal authentication error" })).toMatch(
      /went wrong on our side/,
    );
  });
});
