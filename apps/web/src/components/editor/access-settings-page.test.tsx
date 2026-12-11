import type { NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/notes-api";
import { getEntryContextMenuFlags } from "@/types/editor";
import {
  AccessSettingsView,
  describeAllowlistAddError,
  describeSettingsSource,
  getAllowlistEffects,
  getModeChangeConfirmation,
  getRestoreInheritanceConfirmation,
  isSafeInternalReturnPath,
  resolveBackToNoteTarget,
  runNodeMutation,
  shouldFetchAccessSettings,
  validateAllowlistUsername,
  type AccessSettingsViewProps,
} from "./access-settings-page";
import { EffectiveAccessPanel } from "./effective-access-panel";

const noop = () => {};

function renderView(overrides: Partial<AccessSettingsViewProps> = {}): string {
  const props: AccessSettingsViewProps = {
    nodeName: "Interview notes",
    breadcrumbParts: ["field-notes", "research", "interview-notes"],
    governingPath: "/field-notes/research/interview-notes",
    loadState: { status: "loading" },
    optimisticMode: null,
    saving: false,
    saveFeedback: null,
    confirmation: null,
    allowlistInput: "",
    allowlistLevel: "read",
    allowlistAdding: false,
    allowlistRemovingKey: null,
    allowlistError: null,
    onRetry: noop,
    onBackToNote: noop,
    onSelectMode: noop,
    onRequestRestoreInheritance: noop,
    onConfirmPending: noop,
    onCancelPending: noop,
    onAllowlistInputChange: noop,
    onAllowlistLevelChange: noop,
    onAddAllowlistUser: noop,
    onRemoveAllowlistUser: noop,
    ...overrides,
  };

  return renderToStaticMarkup(createElement(AccessSettingsView, props));
}

const defaultSettings: NodeAccessSettingsResponse = {
  own: null,
  effective: {
    mode: "public_read",
    allowlists: { read: [], write: [] },
    secrets: { read: false, write: false },
  },
  governingNode: null,
};

const inheritedSettings: NodeAccessSettingsResponse = {
  own: null,
  effective: {
    mode: "private",
    allowlists: { read: ["alex"], write: [] },
    secrets: { read: false, write: true },
  },
  governingNode: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "research",
    displayName: "Research",
    isFolder: true,
  },
};

const ownPrivateSettings: NodeAccessSettingsResponse = {
  own: {
    mode: "private",
    allowlists: { read: ["alex"], write: ["jules"] },
    secrets: { read: true, write: true },
  },
  effective: {
    mode: "private",
    allowlists: { read: ["alex"], write: ["jules"] },
    secrets: { read: true, write: true },
  },
  governingNode: {
    id: "22222222-2222-4222-8222-222222222222",
    name: "interview-notes",
    displayName: "Interview notes",
    isFolder: false,
  },
};

describe("AccessSettingsView", () => {
  it("renders 3-column layout when treeSection is provided", () => {
    const html = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      treeSection: createElement("aside", { "aria-label": "Treasure tree" }, "Tree content"),
    });
    expect(html).toContain("Tree content");
    expect(html).toContain("Effective access");
    expect(html).toContain("Allowlists");
  });

  it("renders full-screen header, breadcrumb, and footer without Close or Save changes buttons", () => {
    const html = renderView({ loadState: { status: "ready", data: ownPrivateSettings } });
    expect(html).toContain("Owner settings");
    expect(html).toContain("field-notes");
    expect(html).toContain("research");
    expect(html).toContain("interview-notes");
    expect(html).toContain("Changes apply immediately.");
    expect(html).toContain("Back to note");
    expect(html).not.toContain("Save changes");
    expect(html).not.toContain(">Close<");
  });

  it("renders loading state without mode selector or Saved badge", () => {
    const html = renderView({ loadState: { status: "loading" } });
    expect(html).toContain("Loading access settings");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Saved ·");
  });

  it("renders load error state with Retry loading button and no Saved badge", () => {
    const html = renderView({ loadState: { status: "error", message: "Network failed." } });
    expect(html).toContain("Couldn&#x27;t load access settings");
    expect(html).toContain("Network failed.");
    expect(html).toContain("Retry loading");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Saved ·");
  });

  it("renders default settings without Use inherited settings button and with Customize this node", () => {
    const html = renderView({ loadState: { status: "ready", data: defaultSettings } });
    expect(html).toContain("Using default settings");
    expect(html).toContain("Customize this node");
    expect(html).toContain("Effective access");
    expect(html).toContain("DEFAULT RULESET");
    expect(html).toContain("Public read-only");
    expect(html).toContain("Public read-write");
    expect(html).toContain("Private");
    expect(html).not.toContain("Use inherited settings");
    expect(html).toContain('aria-checked="true"');
  });

  it("renders inherited settings with the governing node path, read-only allowlists, and Customize this node", () => {
    const html = renderView({ loadState: { status: "ready", data: inheritedSettings } });
    expect(html).toContain("Saved · inherited");
    expect(html).toContain("Inheriting settings from Research");
    expect(html).toContain("Customize this node");
    expect(html).toContain("INHERITED RULESET");
    expect(html).toContain("/field-notes/research");
    expect(html).toContain("Inherited from Research · read-only");
    expect(html).toContain("@alex");
    expect(html).not.toContain("Use inherited settings");
    expect(html).not.toContain("Remove @alex");
    expect(html).not.toContain("Allowlist username");
    expect(html).not.toContain("Add an existing username");
  });

  it("renders own settings with allowlist editor and effective access panel, omitting blacklist", () => {
    const html = renderView({ loadState: { status: "ready", data: ownPrivateSettings } });
    expect(html).toContain("Using this node&#x27;s own settings");
    expect(html).toContain("Use inherited settings");
    expect(html).not.toContain("Customize this node");
    expect(html).toContain("Allowlists");
    expect(html).toContain("Effective access");
    expect(html).toContain("LOCAL RULESET");
    expect(html).toContain("/field-notes/research/interview-notes");
    expect(html).toContain("All entries above use this node&#x27;s ruleset.");
    expect(html).toContain("@alex");
    expect(html).toContain("@jules");
    expect(html).toContain("Add to read");
    expect(html).not.toContain("Blacklist");
  });

  it("renders refresh_error without showing stale effective access or editors", () => {
    const html = renderView({
      loadState: { status: "refresh_error", message: "Reload failed." },
    });
    expect(html).toContain("Changes were saved, but couldn&#x27;t reload settings");
    expect(html).toContain("Reload failed.");
    expect(html).toContain("Retry loading");
    expect(html).not.toContain("Effective access");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Saved ·");
  });

  it("marks inactive allowlists in public_read and public_write modes", () => {
    const publicReadHtml = renderView({
      loadState: {
        status: "ready",
        data: {
          ...ownPrivateSettings,
          own: { ...ownPrivateSettings.own!, mode: "public_read" },
          effective: { ...ownPrivateSettings.effective, mode: "public_read" },
        },
      },
    });
    expect(publicReadHtml).toContain("READ · NOT REQUIRED");
    expect(publicReadHtml).toContain("Add to write");
    expect(publicReadHtml).not.toContain("Add to read");

    const publicWriteHtml = renderView({
      loadState: {
        status: "ready",
        data: {
          ...ownPrivateSettings,
          own: { ...ownPrivateSettings.own!, mode: "public_write" },
          effective: { ...ownPrivateSettings.effective, mode: "public_write" },
        },
      },
    });
    expect(publicWriteHtml).toContain("READ · NOT REQUIRED");
    expect(publicWriteHtml).toContain("WRITE · NOT REQUIRED");
    expect(publicWriteHtml).toContain("Stored · inactive while public read-write");
    expect(publicWriteHtml).not.toContain("Allowlist username");
    expect(publicWriteHtml).toContain("Remove @alex from read allowlist");
  });

  it("renders per-action loading and error feedback for allowlists", () => {
    const addingHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      allowlistAdding: true,
    });
    expect(addingHtml).toContain("Adding…");

    const removingHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      allowlistRemovingKey: "read:alex",
    });
    expect(removingHtml).toContain("Removing…");

    const errorHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      allowlistInput: "@alxe",
      allowlistError: 'Username "@alxe" wasn\'t found.',
    });
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("@alxe");
  });

  it("hides Saved · badge while saving", () => {
    const savingHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      optimisticMode: "public_read",
      saving: true,
    });
    expect(savingHtml).toContain("Saving…");
    expect(savingHtml).not.toContain("Saved ·");
  });

  it("tailors empty allowlist helper text to public_read (write only)", () => {
    const html = renderView({
      loadState: {
        status: "ready",
        data: {
          ...ownPrivateSettings,
          own: { mode: "public_read", allowlists: { read: [], write: [] }, secrets: { read: false, write: false } },
          effective: {
            mode: "public_read",
            allowlists: { read: [], write: [] },
            secrets: { read: false, write: false },
          },
        },
      },
    });
    expect(html).toContain("No usernames added");
    expect(html).toContain("Add an existing username to the write allowlist.");
    expect(html).not.toContain("read or write allowlist");
  });

  it("renders saved and error feedback states", () => {
    const savedHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      saveFeedback: { kind: "saved" },
    });
    expect(savedHtml).toContain("Saved");

    const errorHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      saveFeedback: { kind: "error", message: "Couldn't save the access mode." },
    });
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("Couldn&#x27;t save the access mode.");
  });

  it("renders confirmation dialog when pending confirmation is present", () => {
    const confirmation = getModeChangeConfirmation(ownPrivateSettings, "public_write");
    const html = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      confirmation,
    });
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain("Make this node public read-write?");
    expect(html).toContain("Anyone with the link will be able to read and edit this node.");
    expect(html).toContain("Stored allowlists and secrets remain saved");
  });
});

describe("access settings confirmation and source helpers", () => {
  it("describes own, inherited, and default sources", () => {
    expect(describeSettingsSource(ownPrivateSettings).badge).toBe("Saved · custom settings");
    expect(describeSettingsSource(inheritedSettings).heading).toBe("Inheriting settings from Research");
    expect(describeSettingsSource(defaultSettings).badge).toBe("Saved · default");
  });

  it("requires confirmation when choosing public_write", () => {
    const confirmation = getModeChangeConfirmation(defaultSettings, "public_write");
    expect(confirmation).not.toBeNull();
    expect(confirmation?.warnings[0]).toContain("read and edit");
  });

  it("requires confirmation when replacing inheritance that has ancestor allowlists or secrets", () => {
    const confirmation = getModeChangeConfirmation(inheritedSettings, "private");
    expect(confirmation).not.toBeNull();
    expect(confirmation?.warnings[0]).toContain("Research");
    expect(confirmation?.warnings[0]).toContain("stop applying");
  });

  it("does not require confirmation when replacing inheritance without ancestor rules and not public_write", () => {
    const inheritedPlain: NodeAccessSettingsResponse = {
      own: null,
      effective: { mode: "private", allowlists: { read: [], write: [] }, secrets: { read: false, write: false } },
      governingNode: inheritedSettings.governingNode,
    };
    expect(getModeChangeConfirmation(inheritedPlain, "public_read")).toBeNull();
  });

  it("warns when switching own mode from private to public_read invalidates read allowlist/secret", () => {
    const confirmation = getModeChangeConfirmation(ownPrivateSettings, "public_read");
    expect(confirmation).not.toBeNull();
    expect(confirmation?.warnings[0]).toContain("read-only allowlist and read secret");
  });

  it("does not warn when switching own mode to private", () => {
    const ownPublicRead: NodeAccessSettingsResponse = {
      ...ownPrivateSettings,
      own: { ...ownPrivateSettings.own!, mode: "public_read" },
      effective: { ...ownPrivateSettings.effective, mode: "public_read" },
    };
    expect(getModeChangeConfirmation(ownPublicRead, "private")).toBeNull();
  });

  it("warns when restoring inheritance that own allowlists and secrets are deleted and secret holders lose access", () => {
    const confirmation = getRestoreInheritanceConfirmation(ownPrivateSettings);
    expect(confirmation.kind).toBe("clear_mode");
    expect(confirmation.warnings[0]).toContain("removes this node's own mode, allowlists, and secrets");
    expect(confirmation.warnings[0]).toContain("lose access");
    expect(confirmation.warnings[1]).toContain("allowlists");
  });

  it("does not fire GET when non-owner or closed, even if editor has write permission", () => {
    expect(shouldFetchAccessSettings({ open: true, isOwner: false, nodeId: "node-1" })).toBe(false);
    expect(shouldFetchAccessSettings({ open: false, isOwner: true, nodeId: "node-1" })).toBe(false);
    expect(shouldFetchAccessSettings({ open: true, isOwner: true, nodeId: null })).toBe(false);
    expect(shouldFetchAccessSettings({ open: true, isOwner: true, nodeId: "node-1" })).toBe(true);
  });

  it("hides Sharing & access in context menu for a non-owner who can edit (allowlist, secret, public_write)", () => {
    for (const kind of ["root", "folder", "file"] as const) {
      const nonOwnerEditor = getEntryContextMenuFlags({ canEdit: true, isOwner: false }, kind);
      expect(nonOwnerEditor.showCreate).toBe(true);
      expect(nonOwnerEditor.showAccessSettings).toBe(false);
      expect(nonOwnerEditor.showModify).toBe(kind !== "root");

      const owner = getEntryContextMenuFlags({ canEdit: true, isOwner: true }, kind);
      expect(owner.showAccessSettings).toBe(true);
    }
  });

  it("validates allowlist usernames against shared schema and duplicates", () => {
    expect(validateAllowlistUsername("   ", ["alex"])).toEqual({ ok: false, message: "Enter a username." });
    expect(validateAllowlistUsername("-bob", [])).toEqual({
      ok: false,
      message: "The username cannot start with a hyphen.",
    });
    expect(validateAllowlistUsername("bob_1", [])).toEqual({
      ok: false,
      message: "The username may only contain letters, numbers and hyphens.",
    });
    expect(validateAllowlistUsername("@ALEX", ["alex"])).toEqual({
      ok: false,
      message: "@ALEX is already on this list.",
    });
    expect(validateAllowlistUsername(" @bob ", ["alex"])).toEqual({ ok: true, username: "bob" });
  });

  it("formats allowlist API errors for unknown user and network failures", () => {
    expect(describeAllowlistAddError(new ApiError("No user has this username.", 404, "USER_NOT_FOUND"), "alxe")).toBe(
      'Username "@alxe" wasn\'t found. Check the spelling and try again.',
    );
    expect(describeAllowlistAddError(new Error("boom"), "alxe")).toBe("Couldn't check this username. Try again.");
  });

  it("computes allowlist effects matching resolve.ts", () => {
    expect(getAllowlistEffects("private")).toEqual({ readActive: true, writeActive: true });
    expect(getAllowlistEffects("public_read")).toEqual({ readActive: false, writeActive: true });
    expect(getAllowlistEffects("public_write")).toEqual({ readActive: false, writeActive: false });
  });

  it("ignores stale success or error from an in-flight save after switching nodes, while still refreshing the tree", async () => {
    let resolveSave!: () => void;
    let mounted = true;
    const onTreeRefresh = vi.fn();
    const onLocalSuccess = vi.fn();
    const onLocalError = vi.fn();
    const onFinally = vi.fn();

    const pending = runNodeMutation({
      mutation: () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
      isStillMounted: () => mounted,
      onTreeRefresh,
      onLocalSuccess,
      onLocalError,
      onFinally,
    });

    // User switches to another node before the request finishes.
    mounted = false;
    resolveSave();
    await pending;

    expect(onTreeRefresh).toHaveBeenCalledTimes(1);
    expect(onLocalSuccess).not.toHaveBeenCalled();
    expect(onLocalError).not.toHaveBeenCalled();
    expect(onFinally).not.toHaveBeenCalled();

    let rejectSave!: (err: Error) => void;
    let mountedErr = true;
    const onError2 = vi.fn();
    const onFinally2 = vi.fn();
    const pendingErr = runNodeMutation({
      mutation: () =>
        new Promise<void>((_resolve, reject) => {
          rejectSave = reject;
        }),
      isStillMounted: () => mountedErr,
      onTreeRefresh: vi.fn(),
      onLocalSuccess: vi.fn(),
      onLocalError: onError2,
      onFinally: onFinally2,
    });

    mountedErr = false;
    rejectSave(new Error("boom"));
    await pendingErr;

    expect(onError2).not.toHaveBeenCalled();
    expect(onFinally2).not.toHaveBeenCalled();
  });

  it("validates from return path and falls back to the treasure on external, protocol-relative, or invalid URLs", () => {
    expect(isSafeInternalReturnPath("/u/alice/Work/Plan")).toBe(true);
    expect(isSafeInternalReturnPath("/a/my-vault/note")).toBe(true);
    expect(isSafeInternalReturnPath("https://evil.com")).toBe(false);
    expect(isSafeInternalReturnPath("//evil.com")).toBe(false);
    expect(isSafeInternalReturnPath("/\\evil.com")).toBe(false);
    expect(isSafeInternalReturnPath("/invalid-route")).toBe(false);
    expect(isSafeInternalReturnPath("/u/alice\n//evil.com")).toBe(false);

    expect(resolveBackToNoteTarget({ from: "/u/alice/Work/Plan", username: "alice", treasureName: "Work" })).toBe(
      "/u/alice/Work/Plan",
    );
    expect(resolveBackToNoteTarget({ from: "https://evil.com", username: "alice", treasureName: "Work" })).toBe(
      "/u/alice/Work",
    );
    expect(resolveBackToNoteTarget({ from: "//evil.com", username: "alice", treasureName: "Work" })).toBe(
      "/u/alice/Work",
    );
    expect(resolveBackToNoteTarget({ from: "/unknown", username: "alice", treasureName: "Work" })).toBe(
      "/u/alice/Work",
    );
    expect(resolveBackToNoteTarget({ from: undefined, username: "alice", treasureName: null })).toBe("/u/alice");
  });
});

describe("EffectiveAccessPanel", () => {
  it("renders local ruleset, active lists and secrets in private mode", () => {
    const html = renderToStaticMarkup(
      createElement(EffectiveAccessPanel, {
        settings: ownPrivateSettings,
        governingPath: "/field-notes/research/interview-notes",
      }),
    );
    expect(html).toContain("LOCAL RULESET");
    expect(html).toContain("/field-notes/research/interview-notes");
    expect(html).toContain("No public access");
    expect(html).toContain("Read allowlist");
    expect(html).toContain("@alex");
    expect(html).toContain("Write allowlist");
    expect(html).toContain("@jules");
    expect(html).toContain("Set / Set");
    expect(html).toContain("All entries above use this node&#x27;s ruleset.");
  });

  it("omits inactive read rules in public_read mode and shows write rules", () => {
    const html = renderToStaticMarkup(
      createElement(EffectiveAccessPanel, {
        settings: {
          ...ownPrivateSettings,
          own: { ...ownPrivateSettings.own!, mode: "public_read" },
          effective: { ...ownPrivateSettings.effective, mode: "public_read" },
        },
      }),
    );
    expect(html).toContain("Can read");
    expect(html).toContain("Editing");
    expect(html).toContain("Allowlist or edit secret");
    expect(html).toContain("Write allowlist");
    expect(html).toContain("Edit secret");
    expect(html).not.toContain("Read allowlist");
  });

  it("shows no restrictions in public_write mode", () => {
    const html = renderToStaticMarkup(
      createElement(EffectiveAccessPanel, {
        settings: {
          ...ownPrivateSettings,
          own: { ...ownPrivateSettings.own!, mode: "public_write" },
          effective: { ...ownPrivateSettings.effective, mode: "public_write" },
        },
      }),
    );
    expect(html).toContain("Can read and edit");
    expect(html).toContain("Stored · no restriction");
    expect(html).toContain("Stored · not required");
  });

  it("shows inherited and default origins", () => {
    const inheritedHtml = renderToStaticMarkup(
      createElement(EffectiveAccessPanel, {
        settings: inheritedSettings,
        governingPath: "/field-notes/research/interview-notes",
      }),
    );
    expect(inheritedHtml).toContain("INHERITED RULESET");
    expect(inheritedHtml).toContain("/field-notes/research");

    const defaultHtml = renderToStaticMarkup(createElement(EffectiveAccessPanel, { settings: defaultSettings }));
    expect(defaultHtml).toContain("DEFAULT RULESET");
    expect(defaultHtml).toContain("Default (public read-only)");
  });
});
