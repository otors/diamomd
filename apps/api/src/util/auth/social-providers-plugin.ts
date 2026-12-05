import { authProvidersResponseSchema, type AuthProvidersResponse } from "@diamomd/shared/auth";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";

export function socialProvidersPlugin() {
  return {
    id: "social-providers-availability",
    endpoints: {
      getSocialProviders: createAuthEndpoint(
        "/social-providers",
        {
          method: "GET",
          metadata: {
            openapi: {
              description: "List the social sign-in providers enabled on the server",
              responses: {
                "200": {
                  description: "Enabled providers",
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        properties: {
                          providers: {
                            type: "array",
                            items: { type: "string" },
                            description: authProvidersResponseSchema.shape.providers.description,
                          },
                        },
                        required: ["providers"],
                      },
                    },
                  },
                },
              },
            },
          },
        },
        async (ctx) => {
          const body: AuthProvidersResponse = { providers: Object.keys(ctx.context.options.socialProviders ?? {}) };
          return ctx.json(body);
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
