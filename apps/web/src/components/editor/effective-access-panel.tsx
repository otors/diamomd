import type { AccessMode, NodeAccessSettingsResponse } from "@diamomd/shared/vaults";

export function getModeRuleEffects(mode: AccessMode): { readActive: boolean; writeActive: boolean } {
  return {
    readActive: mode === "private",
    writeActive: mode !== "public_write",
  };
}

function formatUserList(users: readonly string[]): string {
  return users.length > 0 ? users.map((user) => `@${user}`).join(", ") : "None";
}

export function EffectiveAccessPanel({ settings }: { settings: NodeAccessSettingsResponse }) {
  const { own, effective, governingNode } = settings;
  const effects = getModeRuleEffects(effective.mode);

  const origin =
    own !== null
      ? {
          tag: "LOCAL RULESET",
          label: governingNode ? `This node (${governingNode.displayName})` : "This node",
          note: "Ancestor rules do not contribute.",
        }
      : governingNode !== null
        ? {
            tag: "INHERITED RULESET",
            label: `Inherited from ${governingNode.displayName}`,
            note: "Local settings are not set on this node.",
          }
        : {
            tag: "DEFAULT RULESET",
            label: "Default (public read-only)",
            note: "No ancestor has custom settings.",
          };

  const publicAccess =
    effective.mode === "private"
      ? "No public access"
      : effective.mode === "public_read"
        ? "Can read"
        : "Can read and edit";

  const hasWriteAccessRule = effective.allowlists.write.length > 0 || effective.secrets.write;
  const publicReadEditing = hasWriteAccessRule ? "Allowlist or edit secret" : "Owner only";

  return (
    <aside
      aria-label="Effective access"
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-5"
    >
      <div>
        <h3 className="text-base font-semibold">Effective access</h3>
        <p className="text-xs text-muted-foreground">What actually applies to this node</p>
      </div>

      <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3.5">
        <span className="text-[11px] font-medium tracking-wide text-muted-foreground">{origin.tag}</span>
        <span className="text-sm font-medium break-words text-sidebar-primary">{origin.label}</span>
        <span className="text-xs text-muted-foreground">{origin.note}</span>
      </div>

      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">
            {effective.mode === "private" ? "Public access" : "Anyone with the link"}
          </dt>
          <dd className="font-medium">{publicAccess}</dd>
        </div>

        {effective.mode === "public_read" && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Editing</dt>
            <dd className="font-medium">{publicReadEditing}</dd>
          </div>
        )}

        {effects.readActive && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Read allowlist</dt>
            <dd className="font-medium break-words">{formatUserList(effective.allowlists.read)}</dd>
          </div>
        )}

        {effects.writeActive ? (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Write allowlist</dt>
            <dd className="font-medium break-words">{formatUserList(effective.allowlists.write)}</dd>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Allowlists</dt>
            <dd className="font-medium">Stored · no restriction</dd>
          </div>
        )}

        {effective.mode === "private" && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Read / edit secrets</dt>
            <dd className="font-medium">
              {effective.secrets.read ? "Set" : "Not set"} / {effective.secrets.write ? "Set" : "Not set"}
            </dd>
          </div>
        )}

        {effective.mode === "public_read" && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Edit secret</dt>
            <dd className="font-medium">{effective.secrets.write ? "Set" : "Not set"}</dd>
          </div>
        )}

        {effective.mode === "public_write" && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Secrets</dt>
            <dd className="font-medium">Stored · not required</dd>
          </div>
        )}
      </dl>
    </aside>
  );
}
