import { z } from "zod";

export const authProvidersResponseSchema = z.object({
  providers: z.array(z.string()).describe('Social sign-in providers enabled on the server. Example: ["github"].'),
});

export type AuthProvidersResponse = z.infer<typeof authProvidersResponseSchema>;
