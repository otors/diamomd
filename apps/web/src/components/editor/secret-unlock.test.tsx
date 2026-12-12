import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import EditorPage from "@/app/layouts/EditorPage";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import type { NodeSource } from "@/app/node-source";
import { Dialog } from "@/components/ui/dialog";
import { SecretPromptView } from "./secret-prompt";
import { UnlockEditingView } from "./unlock-editing-dialog";

vi.mock("@/components/main-header", () => ({
  MainHeader: () => createElement("header", null, "Header"),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children?: React.ReactNode }) => createElement("a", null, children),
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: "/u/alice/work/doc" }),
}));

vi.mock("@/components/theme-provider", () => ({
  useTheme: () => ({ theme: "dark", setTheme: vi.fn() }),
}));

const noop = () => {};

describe("SecretPromptView", () => {
  it("renders initial typing state with password input, autoComplete=off, and aria-live region", () => {
    const html = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "my-secret",
        onSecretChange: noop,
        submitting: false,
        error: null,
        secondsLeft: 0,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );

    expect(html).toContain("Enter the secret");
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Open note");
    expect(html).toContain("Go back");
  });

  it("disables submit button while submitting to prevent double submit", () => {
    const html = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "my-secret",
        onSecretChange: noop,
        submitting: true,
        error: null,
        secondsLeft: 0,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );

    expect(html).toContain("Opening...");
    expect(html).toContain("disabled");
  });

  it("renders wrong secret state with plural and singular remaining attempts", () => {
    const plural = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "",
        onSecretChange: noop,
        submitting: false,
        error: { kind: "invalid", remainingAttempts: 2 },
        secondsLeft: 0,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );
    expect(plural).toContain("That secret didn&#x27;t work.");
    expect(plural).toContain("2 attempts left.");
    expect(plural).toContain("Try again");
    expect(plural).toContain('aria-invalid="true"');

    const singular = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "",
        onSecretChange: noop,
        submitting: false,
        error: { kind: "invalid", remainingAttempts: 1 },
        secondsLeft: 0,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );
    expect(singular).toContain("1 attempt left. Check the secret before trying again.");
  });

  it("renders 503/network unavailable state without suggesting node existence", () => {
    const html = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "my-secret",
        onSecretChange: noop,
        submitting: false,
        error: { kind: "unavailable" },
        secondsLeft: 0,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );

    expect(html).toContain("Couldn&#x27;t check the secret right now. Please try again.");
  });

  it("renders lockout state with countdown from Retry-After", () => {
    const html = renderToStaticMarkup(
      createElement(SecretPromptView, {
        secret: "",
        onSecretChange: noop,
        submitting: false,
        error: null,
        secondsLeft: 125,
        onSubmit: noop,
        onGoBack: noop,
      }),
    );

    expect(html).toContain("Please wait");
    expect(html).toContain("Try again later");
    expect(html).toContain("2m 5s");
    expect(html).toContain("Go back");
  });
});

describe("UnlockEditingView", () => {
  const renderInDialog = (props: Parameters<typeof UnlockEditingView>[0]) =>
    renderToStaticMarkup(createElement(Dialog, { open: true }, createElement(UnlockEditingView, props)));

  it("renders dialog initial, wrong-secret, and lockout states", () => {
    const initial = renderInDialog({
      secret: "",
      onSecretChange: noop,
      submitting: false,
      error: null,
      secondsLeft: 0,
      onSubmit: noop,
      onCancel: noop,
    });
    expect(initial).toContain("Unlock editing");
    expect(initial).toContain("Cancel");
    expect(initial).toContain('type="password"');

    const invalid = renderInDialog({
      secret: "",
      onSecretChange: noop,
      submitting: false,
      error: { kind: "invalid", remainingAttempts: 1 },
      secondsLeft: 0,
      onSubmit: noop,
      onCancel: noop,
    });
    expect(invalid).toContain("That secret didn&#x27;t work.");
    expect(invalid).toContain("1 attempt left. Check the secret before trying again.");
    expect(invalid).toContain("Try again");

    const lockedOut = renderInDialog({
      secret: "",
      onSecretChange: noop,
      submitting: false,
      error: null,
      secondsLeft: 30,
      onSubmit: noop,
      onCancel: noop,
    });
    expect(lockedOut).toContain("Editing paused");
    expect(lockedOut).toContain("Try again later");
    expect(lockedOut).toContain("30s");
    expect(lockedOut).toContain("Keep reading");
  });
});

describe("EditorPage read-only vs unlocked editing and 404 parity", () => {
  const baseSource = (overrides: Partial<NodeSource>): NodeSource => ({
    vault: {
      status: "ready",
      vault: { id: "11111111-1111-4111-8111-111111111111", displayName: "Work" },
      canEdit: false,
      isOwner: false,
      nodes: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "doc",
          displayName: "Doc",
          extension: "md",
          parentId: "11111111-1111-4111-8111-111111111111",
          isFolder: false,
        },
      ],
      error: null,
      retry: noop,
      addNodes: noop,
      updateNode: noop,
      removeNodes: noop,
    },
    isOwner: false,
    canEditNote: false,
    note: {
      load: { status: "ready", note: { id: "22222222-2222-4222-8222-222222222222", text: "Read-only body text" } },
      retry: noop,
    },
    createNote: async () => "doc",
    createFolder: async () => "dir",
    rename: async () => ({ displayName: "doc", commit: noop }),
    remove: async () => {},
    requestSyncTicket: vi.fn(),
    ...overrides,
  });

  it("renders Public · Read only with Unlock editing button when canEditNote is false and onUnlockEditing is provided", () => {
    const requestSyncTicket = vi.fn();
    const html = renderToStaticMarkup(
      createElement(EditorPage, {
        username: "alice",
        notePath: "Work/Doc",
        activeFilePath: "Doc",
        onNavigateNote: noop,
        onUnlockEditing: noop,
        source: baseSource({ canEditNote: false, requestSyncTicket }),
      }),
    );

    expect(html).toContain("Public · Read only");
    expect(html).toContain("Unlock editing");
    expect(html).toContain("Read-only body text");
  });

  it("renders Read only without Unlock editing button for read-only notes without a write secret", () => {
    const html = renderToStaticMarkup(
      createElement(EditorPage, {
        username: "alice",
        notePath: "Work/Doc",
        activeFilePath: "Doc",
        onNavigateNote: noop,
        source: baseSource({ canEditNote: false }),
      }),
    );

    expect(html).toContain("Read only");
    expect(html).not.toContain("Public · Read only");
    expect(html).not.toContain("Unlock editing");
    expect(html).toContain("Read-only body text");
  });

  it("renders live MarkdownEditor without Read only bar when canEditNote is true", () => {
    const html = renderToStaticMarkup(
      createElement(EditorPage, {
        username: "alice",
        notePath: "Work/Doc",
        activeFilePath: "Doc",
        onNavigateNote: noop,
        source: baseSource({ canEditNote: true }),
      }),
    );

    expect(html).not.toContain("Public · Read only");
    expect(html).not.toContain(">Read only<");
    expect(html).toContain("Loading…");
  });

  it("renders standard NotFoundPage unchanged", () => {
    const html = renderToStaticMarkup(createElement(NotFoundPage));
    expect(html).toContain("This is not the page you are looking for.");
  });
});
