import { z } from "zod";

// Fastify serializes its own errors (validation, body too large) with the route's response
// schema for that status code, so every documented error status must also accept this shape.
export const fastifyErrorSchema = z.object({
  statusCode: z.number().int(),
  code: z.string().optional(),
  error: z.string(),
  message: z.string(),
});
