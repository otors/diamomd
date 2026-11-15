import { z } from "zod";
import { MAX_PATH_BYTES } from "../names/limits.js";
import { NAME_ERROR_CODES } from "../names/validate.js";

export const openNoteBodySchema = z.object({
  path: z
    .string()
    .max(MAX_PATH_BYTES * 3)
    .describe(
      'Note path after "/a/", still percent-encoded exactly as in the browser address bar ' +
        "(take it from `window.location.pathname`, not from a router param, which is already decoded). " +
        'Each "/" starts a subnote. Example: "shopping/my%20list".',
    ),
});

export const openNoteResponseSchema = z.object({
  id: z.uuid(),
  displayPath: z.array(z.string()).describe("Display name of every segment, as stored (first spelling wins)."),
  text: z.string(),
  created: z.boolean().describe("True if this request created the note itself."),
});

export const noteParamsSchema = z.object({
  id: z.uuid(),
});

export const noteResponseSchema = z.object({
  id: z.uuid(),
  text: z.string(),
});

export const saveNoteBodySchema = z.object({
  text: z.string(),
});

export const invalidPathErrorSchema = z.object({
  error: z.literal("INVALID_PATH"),
  code: z.enum(NAME_ERROR_CODES),
  message: z.string(),
  segmentIndex: z.number().int().nonnegative().optional().describe("Index of the first invalid segment."),
});

export const noteNotFoundErrorSchema = z.object({
  error: z.literal("NOTE_NOT_FOUND"),
  message: z.string(),
});

export const syncTicketResponseSchema = z.object({
  ticket: z
    .string()
    .describe("Single-use. Pass it as the `ticket` query parameter when opening the note's sync WebSocket."),
  expiresAt: z.iso.datetime().describe("After this moment the ticket is refused. Request a new one per connection."),
});

export const syncQuerySchema = z.object({
  ticket: z.string().max(100).optional().describe("From `POST /notes/{id}/sync-ticket`. Single-use."),
});

export const invalidSyncTicketErrorSchema = z.object({
  error: z.literal("INVALID_SYNC_TICKET"),
  message: z.string(),
});

export type OpenNoteBody = z.infer<typeof openNoteBodySchema>;
export type OpenNoteResponse = z.infer<typeof openNoteResponseSchema>;
export type NoteParams = z.infer<typeof noteParamsSchema>;
export type NoteResponse = z.infer<typeof noteResponseSchema>;
export type SaveNoteBody = z.infer<typeof saveNoteBodySchema>;
export type InvalidPathError = z.infer<typeof invalidPathErrorSchema>;
export type NoteNotFoundError = z.infer<typeof noteNotFoundErrorSchema>;
export type SyncTicketResponse = z.infer<typeof syncTicketResponseSchema>;
export type SyncQuery = z.infer<typeof syncQuerySchema>;
export type InvalidSyncTicketError = z.infer<typeof invalidSyncTicketErrorSchema>;
