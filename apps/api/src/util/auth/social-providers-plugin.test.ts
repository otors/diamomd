import type { AuthProvidersResponse } from "@diamomd/shared/auth";
import { betterAuth } from "better-auth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { socialProvidersPlugin } from "./social-providers-plugin.js";

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe("GET /api/auth/social-providers", () => {
  it("lists no providers when OAuth is disabled, without needing a session", async () => {
    const response = await app.inject({ method: "GET", url: "/api/auth/social-providers" });

    expect(response.statusCode).toBe(200);
    expect(response.json<AuthProvidersResponse>()).toEqual({ providers: [] });
  });

  it("lists the providers better-auth is configured with", async () => {
    const auth = betterAuth({
      secret: "test-secret-that-is-at-least-32-characters-long",
      baseURL: "http://localhost:3333",
      socialProviders: { github: { clientId: "id", clientSecret: "secret" } },
      plugins: [socialProvidersPlugin()],
    });

    expect(await auth.api.getSocialProviders()).toEqual({ providers: ["github"] });
  });
});
