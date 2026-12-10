import { normalizeUsername, usernameSchema } from "@diamomd/shared/auth";
import type { AccessMode, AllowlistLevel, NodeAccessRules, NodeAccessSettingsResponse } from "@diamomd/shared/vaults";
import { Check, Loader2, ShieldAlert, TriangleAlert } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DiamomdLockup } from "@/components/icons/diamomd-lockup";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import {
  addNodeAllowlistUser,
  clearNodeAccessMode,
  getNodeAccessSettings,
  removeNodeAllowlistUser,
  setNodeAccessMode,
} from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { cn } from "@/lib/utils";
import { EffectiveAccessPanel, getModeRuleEffects } from "./effective-access-panel";
import { AccessTreePanel, deriveTreeContext, useNodeAccessTree } from "./access-tree-panel";
import { NodeSecretsSection } from "./node-secrets-section";

export type AccessModeOption = {
  mode: AccessMode;
  label: string;
  description: string;
};

export const ACCESS_MODE_OPTIONS: readonly AccessModeOption[] = [
  { mode: "public_read", label: "Public read-only", description: "Anyone can read." },
  { mode: "public_write", label: "Public read-write", description: "Anyone can read and edit." },
  { mode: "private", label: "Private", description: "Access requires a rule." },
];

export type PendingConfirmation =
  | {
      kind: "set_mode";
      mode: AccessMode;
      title: string;
      warnings: string[];
      confirmLabel: string;
      destructive?: boolean;
    }
  | {
      kind: "clear_mode";
      title: string;
      warnings: string[];
      confirmLabel: string;
      destructive?: boolean;
    };

export type AccessSettingsLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "refresh_error"; message: string }
  | { status: "ready"; data: NodeAccessSettingsResponse };

function hasAnyRules(rules: NodeAccessRules): boolean {
  return (
    rules.allowlists.read.length > 0 || rules.allowlists.write.length > 0 || rules.secrets.read || rules.secrets.write
  );
}

export function getModeChangeConfirmation(
  settings: NodeAccessSettingsResponse,
  targetMode: AccessMode,
): PendingConfirmation | null {
  const warnings: string[] = [];

  if (targetMode === "public_write") {
    warnings.push("Anyone with the link will be able to read and edit this node.");
  }

  if (settings.own === null && settings.governingNode !== null && hasAnyRules(settings.effective)) {
    warnings.push(
      `This creates own settings for this node. Allowlists and secrets from ${settings.governingNode.displayName} will stop applying here and are not copied.`,
    );
  }

  if (settings.own !== null) {
    if (targetMode === "public_write" && hasAnyRules(settings.own)) {
      warnings.push(
        "Stored allowlists and secrets remain saved, but they have no effect while the node is public read-write.",
      );
    } else if (targetMode === "public_read" && (settings.own.allowlists.read.length > 0 || settings.own.secrets.read)) {
      warnings.push(
        "Your read-only allowlist and read secret remain stored, but they have no effect in public read-only mode.",
      );
    }
  }

  if (warnings.length === 0) return null;

  return {
    kind: "set_mode",
    mode: targetMode,
    title:
      targetMode === "public_write"
        ? "Make this node public read-write?"
        : targetMode === "public_read"
          ? "Switch to public read-only?"
          : "Replace inherited settings?",
    warnings,
    confirmLabel: targetMode === "public_write" ? "Make public read-write" : "Apply mode",
    destructive: targetMode === "public_write",
  };
}

export function getRestoreInheritanceConfirmation(settings: NodeAccessSettingsResponse): PendingConfirmation {
  const warnings = [
    "This removes this node's own mode, allowlists, and secrets. Anyone relying on a secret set on this node will lose access.",
  ];
  if (settings.own && (settings.own.allowlists.read.length > 0 || settings.own.allowlists.write.length > 0)) {
    warnings.push("Users on this node's allowlists will also lose access unless an ancestor grants it.");
  }

  return {
    kind: "clear_mode",
    title: "Use inherited settings?",
    warnings,
    confirmLabel: "Use inherited settings",
    destructive: true,
  };
}

export function describeSettingsSource(settings: NodeAccessSettingsResponse): {
  badge: string;
  heading: string;
  description: string;
} {
  if (settings.own !== null) {
    return {
      badge: "Saved · custom settings",
      heading: "Using this node's own settings",
      description: "Ancestor settings are replaced, not added to these rules.",
    };
  }
  if (settings.governingNode !== null) {
    return {
      badge: "Saved · inherited",
      heading: `Inheriting settings from ${settings.governingNode.displayName}`,
      description: "Choosing a mode below creates own settings for this node and stops inheriting.",
    };
  }
  return {
    badge: "Saved · default",
    heading: "Using default settings",
    description: "No ancestor has custom settings, so public read-only applies by default.",
  };
}

export function describeAccessError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status < 500 && error.message) return error.message;
  return fallback;
}

export { getModeRuleEffects as getAllowlistEffects };

export function validateAllowlistUsername(
  raw: string,
  existingUsers: readonly string[],
): { ok: true; username: string } | { ok: false; message: string } {
  const cleaned = raw.trim().replace(/^@/, "");
  if (cleaned.length === 0) return { ok: false, message: "Enter a username." };

  const parsed = usernameSchema.safeParse(cleaned);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid username." };
  }

  const normalized = normalizeUsername(cleaned);
  if (existingUsers.some((user) => normalizeUsername(user) === normalized)) {
    return { ok: false, message: `@${cleaned} is already on this list.` };
  }

  return { ok: true, username: cleaned };
}

export function describeAllowlistAddError(error: unknown, username: string): string {
  if (error instanceof ApiError) {
    if (error.code === "USER_NOT_FOUND") {
      return `Username "@${username}" wasn't found. Check the spelling and try again.`;
    }
    if (error.status < 500 && error.message) return error.message;
  }
  return "Couldn't check this username. Try again.";
}

export function shouldFetchAccessSettings({
  open,
  nodeId,
  isOwner,
}: {
  open: boolean;
  nodeId: string | null;
  isOwner: boolean;
}): boolean {
  return open && isOwner && nodeId !== null;
}

export function useNodeAccessSettings({
  open,
  nodeId,
  isOwner,
}: {
  open: boolean;
  nodeId: string | null;
  isOwner: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    state: Exclude<AccessSettingsLoadState, { status: "idle" | "loading" }>;
  } | null>(null);

  const shouldFetch = shouldFetchAccessSettings({ open, nodeId, isOwner });
  const requestKey = shouldFetch ? `${nodeId}#${attempt}` : null;
  const activeKeyRef = useRef<string | null>(requestKey);
  const latestSeqRef = useRef(0);
  const refreshControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    activeKeyRef.current = requestKey;
    refreshControllerRef.current?.abort();
    refreshControllerRef.current = null;
    latestSeqRef.current += 1;

    if (!shouldFetch || !nodeId || !requestKey) return;
    const controller = new AbortController();
    const seq = latestSeqRef.current;

    getNodeAccessSettings(nodeId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted && seq === latestSeqRef.current && activeKeyRef.current === requestKey) {
          setLoaded({ key: requestKey, state: { status: "ready", data } });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && seq === latestSeqRef.current && activeKeyRef.current === requestKey) {
          setLoaded({
            key: requestKey,
            state: {
              status: "error",
              message: describeAccessError(error, "Couldn't load access settings. Try again in a moment."),
            },
          });
        }
      });

    return () => {
      controller.abort();
      latestSeqRef.current += 1;
    };
  }, [shouldFetch, nodeId, requestKey]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  const refresh = useCallback(async (): Promise<boolean> => {
    if (!shouldFetch || !nodeId || !requestKey) return false;
    refreshControllerRef.current?.abort();
    const controller = new AbortController();
    refreshControllerRef.current = controller;
    const seq = ++latestSeqRef.current;
    const key = requestKey;

    try {
      const data = await getNodeAccessSettings(nodeId, controller.signal);
      if (controller.signal.aborted || seq !== latestSeqRef.current || activeKeyRef.current !== key) {
        return false;
      }
      setLoaded({ key, state: { status: "ready", data } });
      return true;
    } catch (error) {
      if (controller.signal.aborted || seq !== latestSeqRef.current || activeKeyRef.current !== key) {
        return false;
      }
      setLoaded({
        key,
        state: {
          status: "refresh_error",
          message: describeAccessError(error, "Couldn't reload access settings after saving."),
        },
      });
      return false;
    }
  }, [shouldFetch, nodeId, requestKey]);

  if (!shouldFetch || !requestKey) return { state: { status: "idle" } as const, retry, refresh };
  if (!loaded || loaded.key !== requestKey) return { state: { status: "loading" } as const, retry, refresh };
  return { state: loaded.state, retry, refresh };
}

export type AccessSettingsViewProps = {
  nodeName: string;
  breadcrumbParts?: readonly string[];
  governingPath?: string | null;
  loadState: AccessSettingsLoadState;
  optimisticMode: AccessMode | null;
  saving: boolean;
  saveFeedback: { kind: "saved" } | { kind: "error"; message: string } | null;
  confirmation: PendingConfirmation | null;
  allowlistInput: string;
  allowlistLevel: AllowlistLevel;
  allowlistAdding: boolean;
  allowlistRemovingKey: string | null;
  allowlistError: string | null;
  onRetry: () => void;
  onBackToNote: () => void;
  onSelectMode: (mode: AccessMode) => void;
  onRequestRestoreInheritance: () => void;
  onConfirmPending: () => void;
  onCancelPending: () => void;
  onAllowlistInputChange: (value: string) => void;
  onAllowlistLevelChange: (level: AllowlistLevel) => void;
  onAddAllowlistUser: () => void;
  onRemoveAllowlistUser: (level: AllowlistLevel, username: string) => void;
  treeSection?: ReactNode;
  secretsSection?: ReactNode;
};

export function AccessSettingsView({
  nodeName,
  breadcrumbParts = [],
  governingPath,
  loadState,
  optimisticMode,
  saving,
  saveFeedback,
  confirmation,
  allowlistInput,
  allowlistLevel,
  allowlistAdding,
  allowlistRemovingKey,
  allowlistError,
  onRetry,
  onBackToNote,
  onSelectMode,
  onRequestRestoreInheritance,
  onConfirmPending,
  onCancelPending,
  onAllowlistInputChange,
  onAllowlistLevelChange,
  onAddAllowlistUser,
  onRemoveAllowlistUser,
  treeSection,
  secretsSection,
}: AccessSettingsViewProps) {
  const activeMode = loadState.status === "ready" ? (optimisticMode ?? loadState.data.effective.mode) : null;
  const source = loadState.status === "ready" ? describeSettingsSource(loadState.data) : null;
  const isOwnSettings = loadState.status === "ready" && loadState.data.own !== null;
  const allowlistBusy = saving || allowlistAdding || allowlistRemovingKey !== null;
  const displayedAllowlists =
    loadState.status === "ready" ? (loadState.data.own ?? loadState.data.effective).allowlists : null;
  const effects = activeMode ? getModeRuleEffects(activeMode) : null;
  const effectiveAddLevel: AllowlistLevel = effects?.readActive ? allowlistLevel : "write";
  const canAddAllowlist = isOwnSettings && Boolean(effects?.readActive || effects?.writeActive);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-6">
          <div className="flex min-w-0 items-center gap-4">
            <a className="inline-flex shrink-0 items-center text-current" href="/" aria-label="DiamoMD, Home">
              <DiamomdLockup height={28} />
            </a>
            {breadcrumbParts.length > 0 && (
              <nav
                aria-label="Node path"
                className="flex min-w-0 items-center gap-2 overflow-hidden text-sm text-muted-foreground"
              >
                {breadcrumbParts.map((part, index) => (
                  <Fragment key={`${part}-${index}`}>
                    <span aria-hidden>/</span>
                    <span className="truncate">{part}</span>
                  </Fragment>
                ))}
              </nav>
            )}
          </div>
          <span className="shrink-0 text-sm text-muted-foreground">Owner settings</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-6 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Sharing &amp; access</h1>
            <p className="mt-1 truncate text-sm text-muted-foreground">{nodeName}</p>
          </div>
          {saving && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              Saving…
            </span>
          )}
          {!saving && saveFeedback?.kind === "saved" && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success" role="status">
              <Check className="size-3.5" aria-hidden />
              Saved
            </span>
          )}
          {!saving && !saveFeedback && loadState.status === "ready" && source && (
            <span className="text-xs font-medium text-success">{source.badge}</span>
          )}
        </div>

        <div
          className={cn(
            "grid min-w-0 flex-1 gap-6 lg:items-stretch",
            treeSection
              ? "lg:grid-cols-[270px_minmax(0,1fr)_280px] xl:grid-cols-[280px_minmax(0,1fr)_310px]"
              : "lg:grid-cols-[minmax(0,1fr)_320px]",
          )}
        >
          {treeSection}

          {loadState.status === "loading" && (
            <div
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5 lg:col-span-2"
              role="status"
            >
              <div className="flex items-center gap-2 text-sm font-medium">
                <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
                Loading access settings…
              </div>
              <p className="text-xs text-muted-foreground">
                Retrieving this node&apos;s mode and resolved source. Mode selection is unavailable until loading
                completes.
              </p>
            </div>
          )}

          {loadState.status === "error" && (
            <Alert variant="destructive" className="lg:col-span-2">
              <TriangleAlert className="size-4" aria-hidden />
              <AlertTitle>Couldn&apos;t load access settings</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <span>{loadState.message} Your access settings haven&apos;t been changed.</span>
                <div>
                  <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                    Retry loading
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {loadState.status === "refresh_error" && (
            <Alert variant="destructive" className="lg:col-span-2">
              <TriangleAlert className="size-4" aria-hidden />
              <AlertTitle>Changes were saved, but couldn&apos;t reload settings</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <span>{loadState.message} Latest rules are unavailable until reload succeeds.</span>
                <div>
                  <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                    Retry loading
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {loadState.status === "ready" && source && (
            <>
              <div className="flex min-w-0 flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{source.heading}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{source.description}</p>
                  </div>
                  {loadState.data.own !== null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={saving}
                      onClick={onRequestRestoreInheritance}
                    >
                      Use inherited settings
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={saving}
                      onClick={() => onSelectMode(loadState.data.effective.mode)}
                    >
                      Customize this node
                    </Button>
                  )}
                </div>

                {saveFeedback?.kind === "error" && (
                  <Alert variant="destructive">
                    <TriangleAlert className="size-4" aria-hidden />
                    <AlertTitle>Couldn&apos;t update access settings</AlertTitle>
                    <AlertDescription>{saveFeedback.message}</AlertDescription>
                  </Alert>
                )}

                {confirmation ? (
                  <div
                    role="alertdialog"
                    aria-label={confirmation.title}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-muted/40 p-5"
                  >
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                      <div className="flex flex-col gap-1.5">
                        <p className="text-sm font-semibold">{confirmation.title}</p>
                        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                          {confirmation.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onCancelPending}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={confirmation.destructive ? "destructive" : "default"}
                        disabled={saving}
                        onClick={onConfirmPending}
                      >
                        {confirmation.confirmLabel}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <section
                    aria-label="Access mode"
                    className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold">Access mode</h2>
                      <span className="text-xs text-muted-foreground">Choose one mode</span>
                    </div>
                    <div role="radiogroup" aria-label="Access mode" className="grid gap-3 md:grid-cols-3">
                      {ACCESS_MODE_OPTIONS.map((option) => {
                        const selected = activeMode === option.mode;
                        return (
                          <button
                            key={option.mode}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            disabled={saving}
                            onClick={() => onSelectMode(option.mode)}
                            className={cn(
                              "flex min-w-0 flex-col gap-1.5 rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60",
                              selected
                                ? "border-sidebar-primary bg-sidebar-primary/10 ring-1 ring-sidebar-primary"
                                : "border-border bg-background/40 hover:border-ring",
                            )}
                          >
                            <span
                              className={cn(
                                "flex items-center gap-2 text-sm font-medium whitespace-nowrap",
                                selected && "text-sidebar-primary",
                              )}
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "size-3.5 shrink-0 rounded-full border",
                                  selected
                                    ? "border-4 border-sidebar-primary bg-background"
                                    : "border-muted-foreground/50",
                                )}
                              />
                              {option.label}
                            </span>
                            <span className="text-xs text-muted-foreground">{option.description}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {!confirmation && (
                  <div
                    className={cn(
                      "grid min-w-0 flex-1 gap-5 md:items-stretch",
                      treeSection ? "xl:grid-cols-2" : "md:grid-cols-2",
                    )}
                  >
                    {displayedAllowlists && effects && (
                      <section
                        aria-label="Allowlists"
                        className="flex h-full min-w-0 flex-col justify-between gap-3.5 rounded-xl border border-border bg-card p-5"
                      >
                        <div className="flex flex-col gap-3.5">
                          <div>
                            <h2 className="text-base font-semibold">Allowlists</h2>
                            <p className="text-xs text-muted-foreground">
                              {isOwnSettings
                                ? activeMode === "public_write"
                                  ? "Stored · inactive while public read-write"
                                  : "Usernames · read and write permissions"
                                : loadState.data.governingNode
                                  ? `Inherited from ${loadState.data.governingNode.displayName} · read-only`
                                  : "Default settings · choose a mode above to add allowlists"}
                            </p>
                          </div>

                          {displayedAllowlists.read.length === 0 && displayedAllowlists.write.length === 0 ? (
                            <div className="flex flex-col gap-0.5">
                              <p className="text-sm font-medium">No usernames added</p>
                              {canAddAllowlist && (
                                <p className="text-xs text-muted-foreground">
                                  {effects.readActive
                                    ? "Add an existing username to the read or write allowlist."
                                    : "Add an existing username to the write allowlist."}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="grid gap-4 sm:grid-cols-2">
                              {(
                                [
                                  {
                                    level: "read" as const,
                                    title: "READ",
                                    active: effects.readActive,
                                    users: displayedAllowlists.read,
                                  },
                                  {
                                    level: "write" as const,
                                    title: "WRITE",
                                    active: effects.writeActive,
                                    users: displayedAllowlists.write,
                                  },
                                ] as const
                              ).map((group) => (
                                <div key={group.level} className="flex min-w-0 flex-col gap-1.5">
                                  <span className="text-xs font-medium tracking-wide text-muted-foreground">
                                    {group.title}
                                    {!group.active && " · NOT REQUIRED"}
                                  </span>
                                  {group.users.length === 0 ? (
                                    <p className="text-xs text-muted-foreground">None</p>
                                  ) : (
                                    <ul className="flex flex-col gap-1">
                                      {group.users.map((username) => {
                                        const key = `${group.level}:${username}`;
                                        const removing = allowlistRemovingKey === key;
                                        return (
                                          <li key={key} className="flex flex-wrap items-center gap-1.5 text-sm">
                                            <span className={cn("truncate", !group.active && "text-muted-foreground")}>
                                              @{username}
                                            </span>
                                            {isOwnSettings && (
                                              <>
                                                <span aria-hidden className="text-xs text-muted-foreground">
                                                  ·
                                                </span>
                                                <Button
                                                  type="button"
                                                  size="xs"
                                                  variant="ghost"
                                                  className="h-auto px-1 py-0.5 text-muted-foreground hover:bg-transparent hover:text-foreground"
                                                  disabled={allowlistBusy}
                                                  aria-label={`Remove @${username} from ${group.level} allowlist`}
                                                  onClick={() => onRemoveAllowlistUser(group.level, username)}
                                                >
                                                  {removing ? "Removing…" : "Remove"}
                                                </Button>
                                              </>
                                            )}
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div>
                          {canAddAllowlist && (
                            <form
                              className="flex flex-col gap-2 pt-1"
                              onSubmit={(event) => {
                                event.preventDefault();
                                onAddAllowlistUser();
                              }}
                            >
                              <label htmlFor="allowlist-username" className="text-xs font-medium">
                                Add username
                              </label>
                              <div className="flex flex-wrap items-center gap-2">
                                <Input
                                  id="allowlist-username"
                                  value={allowlistInput}
                                  onChange={(event) => onAllowlistInputChange(event.target.value)}
                                  placeholder="@username"
                                  aria-label="Allowlist username"
                                  aria-invalid={Boolean(allowlistError)}
                                  disabled={allowlistBusy}
                                  className="min-w-36 flex-1"
                                />
                                {effects.readActive && (
                                  <ButtonGroup aria-label="Allowlist permission">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={effectiveAddLevel === "read" ? "secondary" : "outline"}
                                      aria-pressed={effectiveAddLevel === "read"}
                                      disabled={allowlistBusy}
                                      onClick={() => onAllowlistLevelChange("read")}
                                    >
                                      Read
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={effectiveAddLevel === "write" ? "secondary" : "outline"}
                                      aria-pressed={effectiveAddLevel === "write"}
                                      disabled={allowlistBusy}
                                      onClick={() => onAllowlistLevelChange("write")}
                                    >
                                      Write
                                    </Button>
                                  </ButtonGroup>
                                )}
                                <Button type="submit" size="sm" variant="secondary" disabled={allowlistBusy}>
                                  {allowlistAdding ? "Adding…" : `Add to ${effectiveAddLevel}`}
                                </Button>
                              </div>
                              {allowlistError && (
                                <p role="alert" className="text-xs text-destructive">
                                  {allowlistError}
                                </p>
                              )}
                            </form>
                          )}

                          {!canAddAllowlist && allowlistError && (
                            <p role="alert" className="text-xs text-destructive">
                              {allowlistError}
                            </p>
                          )}
                        </div>
                      </section>
                    )}

                    {secretsSection}
                  </div>
                )}
              </div>

              <EffectiveAccessPanel settings={loadState.data} governingPath={governingPath} />
            </>
          )}
        </div>

        <footer className="mt-auto flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-3.5">
          <p className="text-xs text-muted-foreground">Changes apply immediately.</p>
          <Button type="button" size="sm" variant="secondary" onClick={onBackToNote}>
            Back to note
          </Button>
        </footer>
      </main>
    </div>
  );
}

export async function runNodeMutation({
  mutation,
  isStillMounted,
  onTreeRefresh,
  onLocalSuccess,
  onLocalError,
  onFinally,
}: {
  mutation: () => Promise<void>;
  isStillMounted: () => boolean;
  onTreeRefresh: () => void;
  onLocalSuccess: () => Promise<void> | void;
  onLocalError: (error: unknown) => void;
  onFinally: () => void;
}) {
  try {
    await mutation();
    onTreeRefresh();
    if (!isStillMounted()) return;
    await onLocalSuccess();
  } catch (error) {
    if (!isStillMounted()) return;
    onLocalError(error);
  } finally {
    if (isStillMounted()) onFinally();
  }
}

function AccessSettingsNodePanel({
  nodeId,
  nodeName,
  breadcrumbParts,
  governingPath,
  isOwner,
  treeSection,
  onBackToNote,
  onMutationSuccess,
}: {
  nodeId: string;
  nodeName: string;
  breadcrumbParts: readonly string[];
  governingPath: string | null;
  isOwner: boolean;
  treeSection: ReactNode;
  onBackToNote: () => void;
  onMutationSuccess: () => void;
}) {
  const { state: loadState, retry, refresh } = useNodeAccessSettings({ open: true, nodeId, isOwner });
  const [optimisticMode, setOptimisticMode] = useState<AccessMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ kind: "saved" } | { kind: "error"; message: string } | null>(null);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [allowlistInput, setAllowlistInput] = useState("");
  const [allowlistLevel, setAllowlistLevel] = useState<AllowlistLevel>("read");
  const [allowlistAdding, setAllowlistAdding] = useState(false);
  const [allowlistRemovingKey, setAllowlistRemovingKey] = useState<string | null>(null);
  const [allowlistError, setAllowlistError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const resetTransientState = useCallback(() => {
    setOptimisticMode(null);
    setSaving(false);
    setSaveFeedback(null);
    setConfirmation(null);
    setAllowlistInput("");
    setAllowlistError(null);
    setAllowlistAdding(false);
    setAllowlistRemovingKey(null);
  }, []);

  const applyMode = useCallback(
    async (mode: AccessMode) => {
      setConfirmation(null);
      setSaveFeedback(null);
      setOptimisticMode(mode);
      setSaving(true);
      await runNodeMutation({
        mutation: () => setNodeAccessMode(nodeId, mode).then(() => undefined),
        isStillMounted: () => mountedRef.current,
        onTreeRefresh: onMutationSuccess,
        onLocalSuccess: async () => {
          setOptimisticMode(null);
          const refreshed = await refresh();
          if (mountedRef.current && refreshed) setSaveFeedback({ kind: "saved" });
        },
        onLocalError: (error) => {
          setOptimisticMode(null);
          setSaveFeedback({
            kind: "error",
            message: describeAccessError(error, "Couldn't save the access mode. Reverted to the saved setting."),
          });
        },
        onFinally: () => setSaving(false),
      });
    },
    [nodeId, refresh, onMutationSuccess],
  );

  const applyRestoreInheritance = useCallback(async () => {
    setConfirmation(null);
    setSaveFeedback(null);
    setSaving(true);
    await runNodeMutation({
      mutation: () => clearNodeAccessMode(nodeId),
      isStillMounted: () => mountedRef.current,
      onTreeRefresh: onMutationSuccess,
      onLocalSuccess: async () => {
        setOptimisticMode(null);
        const refreshed = await refresh();
        if (mountedRef.current && refreshed) setSaveFeedback({ kind: "saved" });
      },
      onLocalError: (error) => {
        setSaveFeedback({
          kind: "error",
          message: describeAccessError(
            error,
            "Couldn't restore inherited settings. Your custom settings remain active.",
          ),
        });
      },
      onFinally: () => setSaving(false),
    });
  }, [nodeId, refresh, onMutationSuccess]);

  const handleSelectMode = useCallback(
    (mode: AccessMode) => {
      if (loadState.status !== "ready" || saving) return;
      if (loadState.data.own?.mode === mode) return;

      const pending = getModeChangeConfirmation(loadState.data, mode);
      if (pending) {
        setSaveFeedback(null);
        setConfirmation(pending);
        return;
      }
      void applyMode(mode);
    },
    [loadState, saving, applyMode],
  );

  const handleRequestRestoreInheritance = useCallback(() => {
    if (loadState.status !== "ready" || saving || loadState.data.own === null) return;
    setSaveFeedback(null);
    setConfirmation(getRestoreInheritanceConfirmation(loadState.data));
  }, [loadState, saving]);

  const handleConfirmPending = useCallback(() => {
    if (!confirmation || saving) return;
    if (confirmation.kind === "set_mode") {
      void applyMode(confirmation.mode);
    } else {
      void applyRestoreInheritance();
    }
  }, [confirmation, saving, applyMode, applyRestoreInheritance]);

  const handleAddAllowlistUser = useCallback(async () => {
    if (loadState.status !== "ready" || loadState.data.own === null || saving || allowlistAdding) return;

    const { readActive, writeActive } = getModeRuleEffects(loadState.data.own.mode);
    if (!readActive && !writeActive) return;
    const targetLevel: AllowlistLevel = readActive ? allowlistLevel : "write";
    const existing = loadState.data.own.allowlists[targetLevel];

    const validation = validateAllowlistUsername(allowlistInput, existing);
    if (!validation.ok) {
      setAllowlistError(validation.message);
      return;
    }

    setAllowlistError(null);
    setSaveFeedback(null);
    setAllowlistAdding(true);
    await runNodeMutation({
      mutation: () => addNodeAllowlistUser(nodeId, targetLevel, validation.username),
      isStillMounted: () => mountedRef.current,
      onTreeRefresh: onMutationSuccess,
      onLocalSuccess: async () => {
        setAllowlistInput("");
        const refreshed = await refresh();
        if (mountedRef.current && refreshed) setSaveFeedback({ kind: "saved" });
      },
      onLocalError: (error) => {
        setAllowlistError(describeAllowlistAddError(error, validation.username));
      },
      onFinally: () => setAllowlistAdding(false),
    });
  }, [nodeId, loadState, saving, allowlistAdding, allowlistLevel, allowlistInput, refresh, onMutationSuccess]);

  const handleRemoveAllowlistUser = useCallback(
    async (level: AllowlistLevel, username: string) => {
      if (loadState.status !== "ready" || loadState.data.own === null || saving || allowlistRemovingKey) {
        return;
      }
      const key = `${level}:${username}`;
      setAllowlistError(null);
      setSaveFeedback(null);
      setAllowlistRemovingKey(key);
      await runNodeMutation({
        mutation: () => removeNodeAllowlistUser(nodeId, level, username),
        isStillMounted: () => mountedRef.current,
        onTreeRefresh: onMutationSuccess,
        onLocalSuccess: async () => {
          const refreshed = await refresh();
          if (mountedRef.current && refreshed) setSaveFeedback({ kind: "saved" });
        },
        onLocalError: (error) => {
          setAllowlistError(describeAccessError(error, `Couldn't remove @${username}. Try again.`));
        },
        onFinally: () => setAllowlistRemovingKey(null),
      });
    },
    [nodeId, loadState, saving, allowlistRemovingKey, refresh, onMutationSuccess],
  );

  return (
    <AccessSettingsView
      nodeName={nodeName}
      breadcrumbParts={breadcrumbParts}
      governingPath={governingPath}
      loadState={loadState}
      optimisticMode={optimisticMode}
      saving={saving}
      saveFeedback={saveFeedback}
      confirmation={confirmation}
      allowlistInput={allowlistInput}
      allowlistLevel={allowlistLevel}
      allowlistAdding={allowlistAdding}
      allowlistRemovingKey={allowlistRemovingKey}
      allowlistError={allowlistError}
      treeSection={treeSection}
      onRetry={() => {
        resetTransientState();
        retry();
      }}
      onBackToNote={onBackToNote}
      onSelectMode={handleSelectMode}
      onRequestRestoreInheritance={handleRequestRestoreInheritance}
      onConfirmPending={handleConfirmPending}
      onCancelPending={() => setConfirmation(null)}
      onAllowlistInputChange={(value) => {
        setAllowlistInput(value);
        if (allowlistError) setAllowlistError(null);
      }}
      onAllowlistLevelChange={(level) => {
        setAllowlistLevel(level);
        if (allowlistError) setAllowlistError(null);
      }}
      onAddAllowlistUser={() => void handleAddAllowlistUser()}
      onRemoveAllowlistUser={(level, username) => void handleRemoveAllowlistUser(level, username)}
      secretsSection={
        loadState.status === "ready" ? (
          <NodeSecretsSection
            key={nodeId}
            nodeId={nodeId}
            settings={loadState.data}
            activeMode={optimisticMode ?? loadState.data.effective.mode}
            disabled={saving || allowlistAdding || allowlistRemovingKey !== null}
            onRefresh={refresh}
            onMutationSuccess={onMutationSuccess}
            onSavedFeedback={() => setSaveFeedback({ kind: "saved" })}
          />
        ) : null
      }
    />
  );
}

export function isSafeInternalReturnPath(from: string | undefined): from is string {
  if (!from || !from.startsWith("/") || from.startsWith("//")) return false;
  for (let i = 0; i < from.length; i += 1) {
    const code = from.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || from[i] === "\\") return false;
  }
  try {
    const parsed = new URL(from, "http://diamomd.local");
    if (parsed.origin !== "http://diamomd.local") return false;
    const { pathname } = parsed;
    return pathname === "/" || pathname.startsWith("/u/") || pathname.startsWith("/a/");
  } catch {
    return false;
  }
}

export function resolveBackToNoteTarget({
  from,
  username,
  treasureName,
}: {
  from: string | undefined;
  username: string;
  treasureName: string | null;
}): string {
  if (isSafeInternalReturnPath(from)) return from;
  if (treasureName) return `/u/${encodeURIComponent(username)}/${encodeURIComponent(treasureName)}`;
  return `/u/${encodeURIComponent(username)}`;
}

export function AccessSettingsPage({
  nodeId,
  isOwner,
  onSelectNode,
  onBackToNote,
}: {
  nodeId: string;
  isOwner: boolean;
  onSelectNode: (nodeId: string) => void;
  onBackToNote: (treasureName: string | null) => void;
}) {
  const { state: treeState, retry: retryTree, refreshTree } = useNodeAccessTree({ nodeId, isOwner });
  const [toggledFolders, setToggledFolders] = useState<Record<string, boolean>>({});

  const treeData = treeState.status === "ready" ? treeState.data : null;
  const treasureName = treeData
    ? (treeData.nodes.find((node) => node.id === treeData.rootNodeId)?.displayName ?? null)
    : null;
  const { breadcrumbParts, nodeName, governingPath, ancestorFolderIds } = deriveTreeContext(treeData, nodeId);

  const openFolders = treeData
    ? treeData.nodes
        .filter((node) => node.isFolder)
        .filter((node) => toggledFolders[node.id] ?? ancestorFolderIds.includes(node.id))
        .map((node) => node.id)
    : [];

  const treeSection = (
    <AccessTreePanel
      treeState={treeState}
      selectedNodeId={nodeId}
      openFolders={openFolders}
      onToggleFolder={(folderId, open) => setToggledFolders((current) => ({ ...current, [folderId]: open }))}
      onSelectNode={onSelectNode}
      onRetry={retryTree}
    />
  );

  return (
    <AccessSettingsNodePanel
      key={nodeId}
      nodeId={nodeId}
      nodeName={nodeName}
      breadcrumbParts={breadcrumbParts}
      governingPath={governingPath}
      isOwner={isOwner}
      treeSection={treeSection}
      onBackToNote={() => onBackToNote(treasureName)}
      onMutationSuccess={() => void refreshTree(nodeId)}
    />
  );
}
