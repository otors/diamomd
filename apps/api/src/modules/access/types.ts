import type { ACCESS_MODES } from "../../db/schema/nodes/access-settings.js";

export type AccessLevel = "none" | "read" | "write";

export type SecretLevel = "read" | "write";

export type AccessMode = (typeof ACCESS_MODES)[number];

export type NodeAccessSettings = {
  mode: AccessMode;
  readWriteUsers: string[];
  readOnlyUsers: string[];
  secretLevels: SecretLevel[];
  blacklist: { blockEveryone: boolean; userIds: string[] } | null;
};

/** The requested node first, then each ancestor up to its Treasure. */
export type AccessChain = {
  ownerId: string;
  nodes: { nodeId: string; settings: NodeAccessSettings | null }[];
};

export type SecretGrant = { nodeId: string; level: SecretLevel };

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
