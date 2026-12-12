import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "@/components/ui/dialog";
import { SecretPromptView } from "./secret-prompt";
import { UnlockEditingView } from "./unlock-editing-dialog";

vi.mock("@/components/main-header", () => ({
  MainHeader: () => createElement("header", null, "Header"),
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
