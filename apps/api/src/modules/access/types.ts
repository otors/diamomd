import type { AccessMode, AllowlistLevel, SecretLevel } from "@diamomd/shared/vaults";

export type { AccessMode, AllowlistLevel, SecretLevel };

export type AccessLevel = "none" | "read" | "write";

export type StoredSecret = { level: SecretLevel; secretId: string };

export type NodeAccessSettings = {
  mode: AccessMode;
  readWriteUsers: string[];
  readOnlyUsers: string[];
  secrets: StoredSecret[];
  blacklist: { blockEveryone: boolean; userIds: string[] } | null;
};

/** The requested node first, then each ancestor up to its Treasure. */
export type AccessChain = {
  ownerId: string;
  nodes: { nodeId: string; settings: NodeAccessSettings | null }[];
};

export type SecretGrant = { nodeId: string } & StoredSecret;

export type Requester = { userId: string | null; grants: SecretGrant[] };

export type AccessResult = {
  level: AccessLevel;
  isOwner: boolean;
  /** Null when no node in the chain has settings and the default applies. */
  governingNodeId: string | null;
  canRaiseWithSecret: boolean;
};

/** Answer exactly as for a node that doesn't exist: no secret can help this requester. */
export function isHidden(result: AccessResult): boolean {
  return result.level === "none" && !result.canRaiseWithSecret;
}
