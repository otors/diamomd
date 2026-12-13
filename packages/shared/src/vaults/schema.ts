import { z } from "zod";
import { usernameSchema } from "../auth/schema.js";
import { NODE_EXTENSIONS } from "../names/extensions.js";
import { MAX_NAME_BYTES, MAX_PATH_BYTES } from "../names/limits.js";
import { nameSchema } from "../names/schema.js";
import { parseEncodedPath } from "../names/validate.js";

export { invalidPathErrorSchema, noteNotFoundErrorSchema, openNoteResponseSchema } from "../notes/schema.js";

const encodedRelativePathSchema = z
  .string()
  .max(MAX_PATH_BYTES * 3)
  .superRefine((value, ctx) => {
    const result = parseEncodedPath(value);
    if (!result.ok) {
      ctx.addIssue({
        code: "custom",
        message: result.error.message,
        params: { reason: result.error.code, segmentIndex: result.error.segmentIndex },
      });
    }
  });

export const openVaultBodySchema = z.object({
  name: z
    .string()
    .max(MAX_NAME_BYTES * 3)
    .superRefine((value, ctx) => {
      const result = parseEncodedPath(value);
      if (!result.ok) {
        ctx.addIssue({
          code: "custom",
          message: result.error.message,
          params: { reason: result.error.code, segmentIndex: result.error.segmentIndex },
        });
        return;
      }
      if (result.segments.length !== 1) {
        ctx.addIssue({
          code: "custom",
          message: 'The name cannot contain "/".',
          params: { reason: "invalid_character" },
        });
      }
    })
    .describe("Vault name as a single percent-encoded segment (no '/' separators). Example: \"my%20vault\"."),
});

export const openVaultResponseSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  created: z.boolean().describe("True if this request created the vault itself."),
});

export const vaultParamsSchema = z.object({
  vaultId: z.uuid(),
});

/**
 * Provisional UI depth limit for the Explorer sidebar, separate from `MAX_SEGMENTS` (64).
 * Does not alter the server's recursive CTE depth limit.
 */
export const EXPLORER_MAX_DEPTH = 10;

export const vaultNodeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayName: z.string(),
  extension: z.enum(NODE_EXTENSIONS),
  parentId: z.uuid().nullable(),
  isFolder: z.boolean(),
});

export const listVaultNodesResponseSchema = z.object({
  nodes: z.array(vaultNodeSchema),
});

export const openVaultNoteBodySchema = z.object({
  path: encodedRelativePathSchema.describe(
    "Note path relative to the vault, still percent-encoded. " +
      'Each "/" starts a subnote. Example: "shopping/my%20list".',
  ),
});

export const createVaultFolderBodySchema = z.object({
  path: encodedRelativePathSchema.describe(
    'Folder path relative to the vault, still percent-encoded. Each "/" starts a subfolder. Example: "projects/2026".',
  ),
});

export const createVaultFolderResponseSchema = z.object({
  id: z.uuid(),
  displayPath: z.array(z.string()),
  created: z.boolean().describe("True if this request created the target folder itself."),
});

export const nodeParamsSchema = z.object({
  nodeId: z.uuid(),
});

export const renameNodeBodySchema = z.object({
  name: nameSchema.describe("New plain-text name for the node (single segment, not percent-encoded)."),
});

export const renameNodeResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayName: z.string(),
});

export const createNodeBodySchema = z.object({
  parentId: z
    .uuid()
    .nullable()
    .describe("Node to create inside. Null creates a Treasure at the top level of the signed-in user's profile."),
  name: nameSchema.describe("Plain-text name for the new node (single segment, not percent-encoded)."),
  isFolder: z.boolean().describe("Ignored at the top level: a Treasure is always a folder."),
});

export const ACCESS_MODES = ["public_read", "public_write", "private"] as const;

export const accessModeSchema = z
  .enum(ACCESS_MODES)
  .describe("public_read: everyone can read. public_write: everyone can edit. private: only the owner.");

export const setNodeAccessBodySchema = z.object({
  mode: accessModeSchema,
});

export const nodeAccessResponseSchema = z.object({
  nodeId: z.uuid(),
  mode: accessModeSchema,
});

export const nodeAccessAllowlistsSchema = z.object({
  read: z.array(usernameSchema),
  write: z.array(usernameSchema),
});

export const nodeAccessSecretsSchema = z.object({
  read: z.boolean(),
  write: z.boolean(),
});

export const nodeAccessRulesSchema = z.object({
  mode: accessModeSchema,
  allowlists: nodeAccessAllowlistsSchema,
  secrets: nodeAccessSecretsSchema,
});

export const governingNodeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayName: z.string(),
  isFolder: z.boolean(),
});

export const nodeAccessSettingsResponseSchema = z.object({
  own: nodeAccessRulesSchema.nullable(),
  effective: nodeAccessRulesSchema,
  governingNode: governingNodeSchema.nullable(),
});

export const ACCESS_SOURCES = ["own", "inherited", "default"] as const;
export const accessSourceSchema = z.enum(ACCESS_SOURCES);

export const accessTreeNodeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayName: z.string(),
  parentId: z.uuid().nullable(),
  isFolder: z.boolean(),
  effectiveMode: accessModeSchema,
  source: accessSourceSchema,
});

export const nodeAccessTreeResponseSchema = z.object({
  rootNodeId: z.uuid(),
  nodes: z.array(accessTreeNodeSchema),
});

export const SECRET_LEVELS = ["read", "write"] as const;

export const SECRET_MIN_LENGTH = 8;
export const SECRET_MAX_LENGTH = 128;

export const SECRET_MAX_ATTEMPTS_PER_NODE_IP = 10;
export const SECRET_WINDOW_MS_PER_NODE_IP = 15 * 60 * 1000;
/** Provisional global-per-node limit (summed across all IPs); not specified in P5. */
export const SECRET_MAX_ATTEMPTS_PER_NODE = 50;
export const SECRET_WINDOW_MS_PER_NODE = 60 * 60 * 1000;
/** Provisional global-per-IP limit (summed across all nodes); not specified in P5. */
export const SECRET_MAX_ATTEMPTS_PER_IP = 100;
export const SECRET_WINDOW_MS_PER_IP = 60 * 60 * 1000;
/** Provisional per-IP limit for path resolution; not specified in P5. */
export const RESOLVE_MAX_REQUESTS_PER_IP = 120;
export const RESOLVE_WINDOW_MS_PER_IP = 60 * 1000;

export const secretLevelSchema = z
  .enum(SECRET_LEVELS)
  .describe("read: the read-only secret. write: the read-write secret.");

export const nodeSecretParamsSchema = z.object({
  nodeId: z.uuid(),
  level: secretLevelSchema,
});

export const setNodeSecretBodySchema = z.object({
  secret: z.string().min(SECRET_MIN_LENGTH).max(SECRET_MAX_LENGTH),
});

export const unlockNodeBodySchema = z.object({
  secret: z.string().min(1).max(SECRET_MAX_LENGTH),
  level: secretLevelSchema.optional(),
});

export const unlockPathBodySchema = z.object({
  secret: z.string().min(1).max(SECRET_MAX_LENGTH),
  path: z.string().optional(),
});

export const resolvePathQuerySchema = z.object({
  path: z.string().optional(),
});

export const resolvePathAccessSchema = z.object({
  level: z.enum(["read", "write"]),
  isOwner: z.boolean(),
  canRaiseWithSecret: z.boolean(),
});

export const resolvePathResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    node: vaultNodeSchema,
    access: resolvePathAccessSchema,
  }),
  z.object({
    status: z.literal("locked"),
  }),
]);

export const unlockNodeResponseSchema = z.object({
  level: secretLevelSchema,
});

export const invalidSecretErrorSchema = z.object({
  error: z.literal("INVALID_SECRET"),
  message: z.string(),
  remainingAttempts: z.number().int().min(0),
});

export const rateLimitedErrorSchema = z.object({
  error: z.literal("RATE_LIMITED"),
  message: z.string(),
  retryAfterSeconds: z.number().int().positive(),
});

export const serviceUnavailableErrorSchema = z.object({
  error: z.literal("TOO_BUSY"),
  message: z.string(),
});

export const secretConflictErrorSchema = z.object({
  error: z.literal("SECRET_CONFLICT"),
  message: z.string(),
});

export const ALLOWLIST_LEVELS = ["read", "write"] as const;

export const allowlistLevelSchema = z
  .enum(ALLOWLIST_LEVELS)
  .describe("read: the read-only list. write: the read-write list.");

export const nodeAllowlistParamsSchema = z.object({
  nodeId: z.uuid(),
  level: allowlistLevelSchema,
  username: usernameSchema,
});

export const allowlistConflictErrorSchema = z.object({
  error: z.literal("ALLOWLIST_CONFLICT"),
  message: z.string(),
});

export const unauthenticatedErrorSchema = z.object({
  error: z.literal("UNAUTHENTICATED"),
  message: z.string(),
});

export const forbiddenErrorSchema = z.object({
  error: z.literal("FORBIDDEN"),
  message: z.string(),
});

export const vaultNotFoundErrorSchema = z.object({
  error: z.literal("VAULT_NOT_FOUND"),
  message: z.string(),
});

export const nodeNotFoundErrorSchema = z.object({
  error: z.literal("NODE_NOT_FOUND"),
  message: z.string(),
});

export const nameConflictErrorSchema = z.object({
  error: z.literal("NAME_CONFLICT"),
  message: z.string(),
});

export type OpenVaultBody = z.infer<typeof openVaultBodySchema>;
export type OpenVaultResponse = z.infer<typeof openVaultResponseSchema>;
export type VaultParams = z.infer<typeof vaultParamsSchema>;
export type VaultNode = z.infer<typeof vaultNodeSchema>;
export type ListVaultNodesResponse = z.infer<typeof listVaultNodesResponseSchema>;
export type OpenVaultNoteBody = z.infer<typeof openVaultNoteBodySchema>;
export type CreateVaultFolderBody = z.infer<typeof createVaultFolderBodySchema>;
export type CreateVaultFolderResponse = z.infer<typeof createVaultFolderResponseSchema>;
export type NodeParams = z.infer<typeof nodeParamsSchema>;
export type RenameNodeBody = z.infer<typeof renameNodeBodySchema>;
export type RenameNodeResponse = z.infer<typeof renameNodeResponseSchema>;
export type CreateNodeBody = z.infer<typeof createNodeBodySchema>;
export type AccessMode = z.infer<typeof accessModeSchema>;
export type SetNodeAccessBody = z.infer<typeof setNodeAccessBodySchema>;
export type NodeAccessResponse = z.infer<typeof nodeAccessResponseSchema>;
export type NodeAccessAllowlists = z.infer<typeof nodeAccessAllowlistsSchema>;
export type NodeAccessSecrets = z.infer<typeof nodeAccessSecretsSchema>;
export type NodeAccessRules = z.infer<typeof nodeAccessRulesSchema>;
export type GoverningNode = z.infer<typeof governingNodeSchema>;
export type NodeAccessSettingsResponse = z.infer<typeof nodeAccessSettingsResponseSchema>;
export type AccessSource = z.infer<typeof accessSourceSchema>;
export type AccessTreeNode = z.infer<typeof accessTreeNodeSchema>;
export type NodeAccessTreeResponse = z.infer<typeof nodeAccessTreeResponseSchema>;
export type SecretLevel = z.infer<typeof secretLevelSchema>;
export type NodeSecretParams = z.infer<typeof nodeSecretParamsSchema>;
export type SetNodeSecretBody = z.infer<typeof setNodeSecretBodySchema>;
export type UnlockNodeBody = z.infer<typeof unlockNodeBodySchema>;
export type UnlockPathBody = z.infer<typeof unlockPathBodySchema>;
export type ResolvePathQuery = z.infer<typeof resolvePathQuerySchema>;
export type ResolvePathResponse = z.infer<typeof resolvePathResponseSchema>;
export type UnlockNodeResponse = z.infer<typeof unlockNodeResponseSchema>;
export type InvalidSecretError = z.infer<typeof invalidSecretErrorSchema>;
export type RateLimitedError = z.infer<typeof rateLimitedErrorSchema>;
export type ServiceUnavailableError = z.infer<typeof serviceUnavailableErrorSchema>;
export type SecretConflictError = z.infer<typeof secretConflictErrorSchema>;
export type AllowlistLevel = z.infer<typeof allowlistLevelSchema>;
export type NodeAllowlistParams = z.infer<typeof nodeAllowlistParamsSchema>;
export type AllowlistConflictError = z.infer<typeof allowlistConflictErrorSchema>;
export const EXPLORER_LIVE_MAX_PAYLOAD_BYTES = 4096;
export const EXPLORER_LIVE_MAX_SUBSCRIPTIONS = 100;
export const EXPLORER_LIVE_MAX_MESSAGES_PER_SEC = 20;
export const EXPLORER_LIVE_MAX_CONNECTIONS_PER_CLIENT = 10;
export const EXPLORER_LIVE_COALESCE_MS = 150;

export const explorerLiveClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("subscribe"), nodeId: z.uuid() }),
  z.object({ type: z.literal("unsubscribe"), nodeId: z.uuid() }),
]);

export const explorerLiveServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("subscribed"), nodeId: z.uuid() }),
  z.object({ type: z.literal("unsubscribed"), nodeId: z.uuid() }),
  z.object({ type: z.literal("children_changed"), nodeId: z.uuid() }),
]);

export type ExplorerLiveClientMessage = z.infer<typeof explorerLiveClientMessageSchema>;
export type ExplorerLiveServerMessage = z.infer<typeof explorerLiveServerMessageSchema>;
export type VaultNotFoundError = z.infer<typeof vaultNotFoundErrorSchema>;
export type NodeNotFoundError = z.infer<typeof nodeNotFoundErrorSchema>;
export type NameConflictError = z.infer<typeof nameConflictErrorSchema>;
