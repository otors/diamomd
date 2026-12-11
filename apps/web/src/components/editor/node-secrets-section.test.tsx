import type { NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { SECRET_MAX_LENGTH } from "@diamomd/shared/vaults";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/notes-api";
import {
  describeSecretError,
  getSecretEffects,
  NodeSecretsView,
  validateSecretPair,
  type NodeSecretsViewProps,
} from "./node-secrets-section";

const noop = () => {};

const ownPrivateSettings: NodeAccessSettingsResponse = {
  own: {
    mode: "private",
    allowlists: { read: [], write: [] },
    secrets: { read: false, write: true },
  },
  effective: {
    mode: "private",
    allowlists: { read: [], write: [] },
    secrets: { read: false, write: true },
  },
  governingNode: {
    id: "22222222-2222-4222-8222-222222222222",
    name: "interview-notes",
    displayName: "Interview notes",
    isFolder: false,
  },
};

const inheritedSettings: NodeAccessSettingsResponse = {
  own: null,
  effective: {
    mode: "private",
    allowlists: { read: [], write: [] },
    secrets: { read: true, write: false },
  },
  governingNode: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "research",
    displayName: "Research",
    isFolder: true,
  },
};

function renderSecrets(overrides: Partial<NodeSecretsViewProps> = {}): string {
  const props: NodeSecretsViewProps = {
    settings: ownPrivateSettings,
    activeMode: "private",
    disabled: false,
    activeAction: null,
    secretInput: "",
    confirmInput: "",
    fieldError: null,
    submitting: false,
    onStartAction: noop,
    onCancelAction: noop,
    onSecretInputChange: noop,
    onConfirmInputChange: noop,
    onSubmitSetOrReplace: noop,
    onConfirmClear: noop,
    ...overrides,
  };

  return renderToStaticMarkup(createElement(NodeSecretsView, props));
}

describe("NodeSecretsView", () => {
  it("shows only Set / Not set status for own settings without exposing any secret value", () => {
    const html = renderSecrets();
    expect(html).toContain("Read secret");
    expect(html).toContain("Not set");
    expect(html).toContain("Set secret");
    expect(html).toContain("Edit secret");
    expect(html).toContain("Set");
    expect(html).toContain("Replace");
    expect(html).toContain("Clear");
    expect(html).toContain("A stored hash is not a recoverable secret.");
  });

  it("renders inherited secrets as read-only with governing node name", () => {
    const html = renderSecrets({ settings: inheritedSettings });
    expect(html).toContain("Inherited from Research · read-only");
    expect(html).toContain("Set");
    expect(html).toContain("Not set");
    expect(html).not.toContain("Set secret");
    expect(html).not.toContain("Replace");
    expect(html).not.toContain("Clear");
  });

  it("marks inactive secrets in public_read and public_write modes", () => {
    const publicReadHtml = renderSecrets({
      activeMode: "public_read",
      settings: {
        ...ownPrivateSettings,
        own: { ...ownPrivateSettings.own!, mode: "public_read", secrets: { read: true, write: false } },
      },
    });
    expect(publicReadHtml).toContain("Not required");
    expect(publicReadHtml).toContain("Clear");
    expect(publicReadHtml).toContain("Set secret");

    const publicWriteHtml = renderSecrets({
      activeMode: "public_write",
      settings: {
        ...ownPrivateSettings,
        own: { ...ownPrivateSettings.own!, mode: "public_write", secrets: { read: false, write: true } },
      },
    });
    expect(publicWriteHtml).toContain("Stored · inactive while public read-write");
    expect(publicWriteHtml).toContain("Not required");
    expect(publicWriteHtml).not.toContain("Set secret");
    expect(publicWriteHtml).not.toContain("Replace");
    expect(publicWriteHtml).toContain("Clear");
  });

  it("renders masked inputs for set and warning for replace", () => {
    const setHtml = renderSecrets({ activeAction: { kind: "set", level: "read" } });
    expect(setHtml).toContain('type="password"');
    expect(setHtml).toContain('autoComplete="new-password"');
    expect(setHtml).toContain("New read secret");
    expect(setHtml).toContain("Confirm new secret");
    expect(setHtml).toContain("New input is masked. No existing value is loaded.");

    const replaceHtml = renderSecrets({ activeAction: { kind: "replace", level: "write" } });
    expect(replaceHtml).toContain("Replace edit secret");
    expect(replaceHtml).toContain("Anyone relying on the current secret will lose access once it is replaced.");
  });

  it("renders clear confirmation warning that secret holders lose access", () => {
    const clearHtml = renderSecrets({ activeAction: { kind: "clear", level: "write" } });
    expect(clearHtml).toContain('role="alertdialog"');
    expect(clearHtml).toContain("Clear edit secret?");
    expect(clearHtml).toContain("Anyone relying on this secret will lose access.");
    expect(clearHtml).toContain("Keep secret");
    expect(clearHtml).toContain("Clear secret");
  });

  it("renders validation and submitting states", () => {
    const html = renderSecrets({
      activeAction: { kind: "set", level: "read" },
      fieldError: { field: "confirm", message: "Secrets don't match." },
      submitting: true,
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Secrets don&#x27;t match.");
    expect(html).toContain("Saving…");
  });
});

describe("secret validation and helpers", () => {
  it("validates against shared secret schema and confirmation match", () => {
    expect(validateSecretPair("", "")).toEqual({ ok: false, field: "secret", message: "Enter a secret." });
    expect(validateSecretPair("short", "short")).toMatchObject({ ok: false, field: "secret" });
    expect(validateSecretPair("x".repeat(SECRET_MAX_LENGTH + 1), "x".repeat(SECRET_MAX_LENGTH + 1))).toMatchObject({
      ok: false,
      field: "secret",
    });
    expect(validateSecretPair("valid-secret-1", "valid-secret-2")).toEqual({
      ok: false,
      field: "confirm",
      message: "Secrets don't match.",
    });
    expect(validateSecretPair("valid-secret-1", "valid-secret-1")).toEqual({
      ok: true,
      secret: "valid-secret-1",
    });
  });

  it("computes secret effects matching resolve.ts", () => {
    expect(getSecretEffects("private")).toEqual({ readActive: true, writeActive: true });
    expect(getSecretEffects("public_read")).toEqual({ readActive: false, writeActive: true });
    expect(getSecretEffects("public_write")).toEqual({ readActive: false, writeActive: false });
  });

  it("formats 4xx secret conflict errors and network fallbacks", () => {
    expect(
      describeSecretError(
        new ApiError("The read-only and read-write secrets must be different.", 409, "SECRET_CONFLICT"),
        "fallback",
      ),
    ).toBe("The read-only and read-write secrets must be different.");
    expect(describeSecretError(new Error("boom"), "Couldn't save the secret. Try again.")).toBe(
      "Couldn't save the secret. Try again.",
    );
  });
});
