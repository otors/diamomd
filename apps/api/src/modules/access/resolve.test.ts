import { describe, expect, it } from "vitest";
import { resolveAccess } from "./resolve.js";
import {
  isHidden,
  type AccessChain,
  type AccessMode,
  type NodeAccessSettings,
  type Requester,
  type SecretGrant,
} from "./types.js";

const ALICE = "alice";
const ANA = "ana";
const BOB = "bob";
const CARL = "carl";

function settings(mode: AccessMode, extra: Partial<NodeAccessSettings> = {}): NodeAccessSettings {
  return { mode, readWriteUsers: [], readOnlyUsers: [], secretLevels: [], blacklist: null, ...extra };
}

/** Nodes from the requested one up to its Treasure, all owned by Alice. */
function chain(...nodes: [nodeId: string, settings: NodeAccessSettings | null][]): AccessChain {
  return { ownerId: ALICE, nodes: nodes.map(([nodeId, s]) => ({ nodeId, settings: s })) };
}

function as(userId: string | null, grants: SecretGrant[] = []): Requester {
  return { userId, grants };
}

const ANONYMOUS = as(null);

describe("resolveAccess: level table", () => {
  const onlyNode = (s: NodeAccessSettings) => chain(["n", s]);
  const lists = { readWriteUsers: [ANA], readOnlyUsers: [BOB] };

  it.each([
    ["public_read", "everyone", ANONYMOUS, "read"],
    ["public_read", "owner", as(ALICE), "write"],
    ["public_read", "read-write allowlist", as(ANA), "write"],
    ["public_read", "read-only allowlist", as(BOB), "read"],
    ["public_read", "read-write secret", as(null, [{ nodeId: "n", level: "write" }]), "write"],
    ["public_read", "read-only secret", as(null, [{ nodeId: "n", level: "read" }]), "read"],
    ["public_write", "everyone", ANONYMOUS, "write"],
    ["public_write", "owner", as(ALICE), "write"],
    ["public_write", "read-only allowlist", as(BOB), "write"],
    ["public_write", "read-only secret", as(null, [{ nodeId: "n", level: "read" }]), "write"],
    ["private", "everyone", ANONYMOUS, "none"],
    ["private", "a signed-in stranger", as(CARL), "none"],
    ["private", "owner", as(ALICE), "write"],
    ["private", "read-write allowlist", as(ANA), "write"],
    ["private", "read-only allowlist", as(BOB), "read"],
    ["private", "read-write secret", as(null, [{ nodeId: "n", level: "write" }]), "write"],
    ["private", "read-only secret", as(null, [{ nodeId: "n", level: "read" }]), "read"],
  ] as const)("%s, %s → %s", (mode, _who, requester, level) => {
    expect(resolveAccess(requester, onlyNode(settings(mode, lists))).level).toBe(level);
  });
});

describe("resolveAccess: governing node", () => {
  it("defaults to public read-only when no node has settings", () => {
    const ideas = chain(["ideas", null], ["treasure", null]);

    expect(resolveAccess(ANONYMOUS, ideas)).toEqual({
      level: "read",
      isOwner: false,
      governingNodeId: null,
      canRaiseWithSecret: false,
    });
    expect(resolveAccess(as(ALICE), ideas)).toEqual({
      level: "write",
      isOwner: true,
      governingNodeId: null,
      canRaiseWithSecret: false,
    });
  });

  it("uses the nearest ancestor with settings", () => {
    const result = resolveAccess(ANONYMOUS, chain(["note", null], ["folder", settings("private")], ["t", null]));

    expect(result.governingNodeId).toBe("folder");
    expect(result.level).toBe("none");
  });

  it("ignores every ancestor once the node has its own settings (public, private, public)", () => {
    const t = settings("public_read");
    const f = settings("private");
    const n = settings("public_write");

    expect(resolveAccess(ANONYMOUS, chain(["T", t])).level).toBe("read");
    expect(isHidden(resolveAccess(ANONYMOUS, chain(["F", f], ["T", t])))).toBe(true);
    expect(resolveAccess(ANONYMOUS, chain(["N", n], ["F", f], ["T", t]))).toMatchObject({
      level: "write",
      governingNodeId: "N",
    });
  });

  it("inherits a list until the child gets its own settings, then replaces it", () => {
    const t = settings("private", { readOnlyUsers: [ANA] });

    expect(resolveAccess(as(ANA), chain(["C", null], ["T", t]))).toMatchObject({
      level: "read",
      governingNodeId: "T",
    });
    expect(resolveAccess(as(ANA), chain(["C", settings("public_read")], ["T", t]))).toMatchObject({
      level: "read",
      governingNodeId: "C",
    });
    expect(resolveAccess(as(BOB), chain(["C", settings("public_read")], ["T", t])).level).toBe("read");
  });
});

describe("resolveAccess: owner and lists", () => {
  it("gives the owner write even when blocked by everyone", () => {
    const s = settings("private", { blacklist: { blockEveryone: true, userIds: [ALICE] } });

    expect(resolveAccess(as(ALICE), chain(["n", s]))).toMatchObject({ level: "write", isOwner: true });
  });

  it("gives someone on both allowlists the higher level", () => {
    const s = settings("private", { readWriteUsers: [ANA], readOnlyUsers: [ANA] });

    expect(resolveAccess(as(ANA), chain(["n", s])).level).toBe("write");
  });

  it("isn't owner for anyone else", () => {
    const s = settings("private", { readWriteUsers: [ANA] });

    expect(resolveAccess(as(ANA), chain(["n", s])).isOwner).toBe(false);
  });
});

describe("resolveAccess: secrets", () => {
  it("lets a read-write secret on a public node raise to write, for everything inheriting from it", () => {
    const note = settings("public_read", { secretLevels: ["write"] });
    const visitor = as(null, [{ nodeId: "note", level: "write" }]);

    expect(resolveAccess(ANONYMOUS, chain(["note", note], ["T", null]))).toMatchObject({
      level: "read",
      canRaiseWithSecret: true,
    });
    expect(resolveAccess(visitor, chain(["note", note], ["T", null])).level).toBe("write");
    expect(resolveAccess(visitor, chain(["child", null], ["note", note], ["T", null])).level).toBe("write");
  });

  it("doesn't apply a grant to another branch", () => {
    const visitor = as(null, [{ nodeId: "note", level: "write" }]);

    expect(resolveAccess(visitor, chain(["other", settings("public_read")], ["T2", null])).level).toBe("read");
    expect(resolveAccess(visitor, chain(["other", null], ["T2", null])).level).toBe("read");
  });

  it("doesn't apply an ancestor's grant below a node with its own settings", () => {
    const visitor = as(null, [{ nodeId: "T", level: "write" }]);
    const t = settings("private", { secretLevels: ["write"] });

    expect(isHidden(resolveAccess(visitor, chain(["C", settings("private")], ["T", t])))).toBe(true);
  });

  it("shows the secret prompt on a private node with a secret", () => {
    const result = resolveAccess(ANONYMOUS, chain(["n", settings("private", { secretLevels: ["read"] })]));

    expect(result).toMatchObject({ level: "none", canRaiseWithSecret: true });
    expect(isHidden(result)).toBe(false);
  });

  it("hides a private node without a secret", () => {
    expect(isHidden(resolveAccess(ANONYMOUS, chain(["n", settings("private")])))).toBe(true);
  });

  it("offers a raise only when a secret gives more than the current level", () => {
    const readSecret = settings("public_read", { secretLevels: ["read"] });
    const both = settings("private", { secretLevels: ["read", "write"] });
    const readGrant = as(null, [{ nodeId: "n", level: "read" }]);
    const writeGrant = as(null, [{ nodeId: "n", level: "write" }]);

    expect(resolveAccess(ANONYMOUS, chain(["n", readSecret])).canRaiseWithSecret).toBe(false);
    expect(resolveAccess(readGrant, chain(["n", both])).canRaiseWithSecret).toBe(true);
    expect(resolveAccess(writeGrant, chain(["n", both])).canRaiseWithSecret).toBe(false);
    const publicWrite = settings("public_write", { secretLevels: ["write"] });
    expect(resolveAccess(ANONYMOUS, chain(["n", publicWrite])).canRaiseWithSecret).toBe(false);
    expect(resolveAccess(as(ALICE), chain(["n", both])).canRaiseWithSecret).toBe(false);
  });
});

describe("resolveAccess: blacklist", () => {
  const blacklisted = settings("private", {
    secretLevels: ["read"],
    readOnlyUsers: [ANA],
    blacklist: { blockEveryone: false, userIds: [BOB, ANA] },
  });

  it("hides the node from an anonymous visitor until they log in", () => {
    expect(isHidden(resolveAccess(ANONYMOUS, chain(["n", blacklisted])))).toBe(true);
    expect(resolveAccess(as(null, [{ nodeId: "n", level: "read" }]), chain(["n", blacklisted])).level).toBe("none");
  });

  it("offers the prompt to a signed-in user who isn't blocked", () => {
    expect(resolveAccess(as(CARL), chain(["n", blacklisted]))).toMatchObject({
      level: "none",
      canRaiseWithSecret: true,
    });
    expect(resolveAccess(as(CARL, [{ nodeId: "n", level: "read" }]), chain(["n", blacklisted])).level).toBe("read");
  });

  it("gives a blocked user Not Found, even with a correct secret", () => {
    const bob = as(BOB, [{ nodeId: "n", level: "read" }]);

    expect(isHidden(resolveAccess(bob, chain(["n", blacklisted])))).toBe(true);
  });

  it("never blocks someone on an allowlist", () => {
    expect(resolveAccess(as(ANA), chain(["n", blacklisted])).level).toBe("read");
  });

  it("lets only the allowlist and the owner in when blocking everyone", () => {
    const s = settings("private", {
      secretLevels: ["read", "write"],
      readOnlyUsers: [ANA],
      blacklist: { blockEveryone: true, userIds: [] },
    });

    expect(resolveAccess(as(ANA), chain(["n", s]))).toMatchObject({ level: "read", canRaiseWithSecret: true });
    expect(resolveAccess(as(ALICE), chain(["n", s])).level).toBe("write");
    expect(isHidden(resolveAccess(as(CARL, [{ nodeId: "n", level: "write" }]), chain(["n", s])))).toBe(true);
    expect(isHidden(resolveAccess(ANONYMOUS, chain(["n", s])))).toBe(true);
  });

  it("ignores a blacklist unless the node is private", () => {
    const s = settings("public_read", { secretLevels: ["write"], blacklist: { blockEveryone: true, userIds: [BOB] } });

    expect(resolveAccess(as(BOB), chain(["n", s]))).toMatchObject({ level: "read", canRaiseWithSecret: true });
    expect(resolveAccess(ANONYMOUS, chain(["n", s])).canRaiseWithSecret).toBe(true);
  });

  it("treats an empty blacklist as none", () => {
    const s = settings("private", { secretLevels: ["read"], blacklist: { blockEveryone: false, userIds: [] } });

    expect(resolveAccess(ANONYMOUS, chain(["n", s])).canRaiseWithSecret).toBe(true);
  });
});
