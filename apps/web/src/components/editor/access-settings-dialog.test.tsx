import type { NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dialog } from "@/components/ui/dialog";
import { getEntryContextMenuFlags } from "@/types/editor";
import {
  AccessSettingsView,
  describeSettingsSource,
  getModeChangeConfirmation,
  getRestoreInheritanceConfirmation,
  shouldFetchAccessSettings,
  type AccessSettingsViewProps,
} from "./access-settings-dialog";

const noop = () => {};

function renderView(overrides: Partial<AccessSettingsViewProps> = {}): string {
  const props: AccessSettingsViewProps = {
    nodeName: "Interview notes",
    loadState: { status: "loading" },
    optimisticMode: null,
    saving: false,
    saveFeedback: null,
    confirmation: null,
    onRetry: noop,
    onSelectMode: noop,
    onRequestRestoreInheritance: noop,
    onConfirmPending: noop,
    onCancelPending: noop,
    ...overrides,
  };

  return renderToStaticMarkup(createElement(Dialog, { open: true }, createElement(AccessSettingsView, props)));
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
  it("renders loading state without mode selector", () => {
    const html = renderView({ loadState: { status: "loading" } });
    expect(html).toContain("Loading access settings");
    expect(html).not.toContain('role="radiogroup"');
  });

  it("renders load error state with Retry loading button", () => {
    const html = renderView({ loadState: { status: "error", message: "Network failed." } });
    expect(html).toContain("Couldn&#x27;t load access settings");
    expect(html).toContain("Network failed.");
    expect(html).toContain("Retry loading");
    expect(html).not.toContain('role="radiogroup"');
  });

  it("renders default settings without Use inherited settings button", () => {
    const html = renderView({ loadState: { status: "ready", data: defaultSettings } });
    expect(html).toContain("Using default settings");
    expect(html).toContain("Public read-only");
    expect(html).toContain("Public read-write");
    expect(html).toContain("Private");
    expect(html).not.toContain("Use inherited settings");
    expect(html).toContain('aria-checked="true"');
  });

  it("renders inherited settings with the governing node name", () => {
    const html = renderView({ loadState: { status: "ready", data: inheritedSettings } });
    expect(html).toContain("Inheriting settings from Research");
    expect(html).not.toContain("Use inherited settings");
  });

  it("renders own settings with Use inherited settings action and omits out-of-scope editors", () => {
    const html = renderView({ loadState: { status: "ready", data: ownPrivateSettings } });
    expect(html).toContain("Using this node&#x27;s own settings");
    expect(html).toContain("Use inherited settings");
    expect(html).not.toContain("Blacklist");
    expect(html).not.toContain("Effective access");
    expect(html).not.toContain("Add username");
    expect(html).not.toContain("Set secret");
  });

  it("renders saving, saved, and error feedback states", () => {
    const savingHtml = renderView({
      loadState: { status: "ready", data: ownPrivateSettings },
      optimisticMode: "public_read",
      saving: true,
    });
    expect(savingHtml).toContain("Saving…");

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
    expect(describeSettingsSource(ownPrivateSettings).badge).toBe("Custom settings");
    expect(describeSettingsSource(inheritedSettings).heading).toBe("Inheriting settings from Research");
    expect(describeSettingsSource(defaultSettings).badge).toBe("Default");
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
});
