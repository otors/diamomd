import type {
  AccessChain,
  AccessLevel,
  AccessMode,
  AccessResult,
  NodeAccessSettings,
  Requester,
  SecretLevel,
} from "./types.js";

export const DEFAULT_SETTINGS: NodeAccessSettings = {
  mode: "public_read",
  readWriteUsers: [],
  readOnlyUsers: [],
  secrets: [],
  blacklist: null,
};

const RANK: Record<AccessLevel, number> = { none: 0, read: 1, write: 2 };

const EVERYONE: Record<AccessMode, AccessLevel> = { public_read: "read", public_write: "write", private: "none" };

/** What a read-write or read-only allowlist entry, secret or grant gives under each mode. */
const GRANTED: Record<AccessMode, Record<SecretLevel, AccessLevel>> = {
  public_read: { write: "write", read: "none" },
  public_write: { write: "none", read: "none" },
  private: { write: "write", read: "read" },
};

export function fitsMode(mode: AccessMode, level: SecretLevel): boolean {
  return GRANTED[mode][level] !== "none";
}

function highest(levels: AccessLevel[]): AccessLevel {
  return levels.reduce((best, level) => (RANK[level] > RANK[best] ? level : best), "none");
}

export function resolveAccess(requester: Requester, chain: AccessChain): AccessResult {
  const governing = chain.nodes.find((node) => node.settings !== null);
  const governingNodeId = governing?.nodeId ?? null;
  const settings = governing?.settings ?? DEFAULT_SETTINGS;
  const { userId } = requester;

  if (userId !== null && userId === chain.ownerId) {
    return { level: "write", isOwner: true, governingNodeId, canRaiseWithSecret: false };
  }

  const granted = GRANTED[settings.mode];
  const onReadWrite = userId !== null && settings.readWriteUsers.includes(userId);
  const onReadOnly = userId !== null && settings.readOnlyUsers.includes(userId);

  const { blacklist } = settings;
  const hasBlacklist =
    settings.mode === "private" && blacklist !== null && (blacklist.blockEveryone || blacklist.userIds.length > 0);
  const blocked =
    hasBlacklist &&
    userId !== null &&
    !onReadWrite &&
    !onReadOnly &&
    (blacklist.blockEveryone || blacklist.userIds.includes(userId));
  const mayUseSecrets = governingNodeId !== null && !blocked && !(hasBlacklist && userId === null);

  const grants = mayUseSecrets
    ? requester.grants.filter(
        (grant) =>
          grant.nodeId === governingNodeId &&
          settings.secrets.some((secret) => secret.level === grant.level && secret.secretId === grant.secretId),
      )
    : [];

  const level = highest([
    EVERYONE[settings.mode],
    onReadWrite ? granted.write : "none",
    onReadOnly ? granted.read : "none",
    ...grants.map((grant) => granted[grant.level]),
  ]);

  const canRaiseWithSecret =
    mayUseSecrets && settings.secrets.some((secret) => RANK[granted[secret.level]] > RANK[level]);

  return { level, isOwner: false, governingNodeId, canRaiseWithSecret };
}
