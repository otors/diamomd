import { z } from "zod";

export const userProfileParamsSchema = z.object({
  username: z.string().min(1).describe('Username in any casing. Example: "Alice".'),
});

export const treasureSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayName: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const userProfileResponseSchema = z.object({
  user: z.object({
    username: z.string(),
    displayUsername: z.string(),
  }),
  treasures: z.array(treasureSchema).describe("Top-level folders owned by the user, newest first."),
  canCreateTreasure: z.boolean().describe("True when the viewer may create Treasures under this username."),
});

export const userNotFoundErrorSchema = z.object({
  error: z.literal("USER_NOT_FOUND"),
  message: z.string(),
});

export type Treasure = z.infer<typeof treasureSchema>;
export type UserProfileResponse = z.infer<typeof userProfileResponseSchema>;
