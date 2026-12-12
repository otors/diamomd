import { ShieldAlert } from "lucide-react";
import { useState, type ComponentPropsWithoutRef } from "react";
import { Button } from "@/components/ui/button";
import { parseSafeIframeUrl } from "@/lib/markdown-sanitize";
import { cn } from "@/lib/utils";

type ExternalEmbedFrameProps = ComponentPropsWithoutRef<"iframe"> & {
  embedsEnabled?: boolean;
  onEnableEmbeds?: () => void;
};

/**
 * Renders a sanitized `<iframe>` inside a restricted `sandbox`, or a safe placeholder
 * when external embeds are disabled or the target host is not in the trusted allowlist.
 */
export function ExternalEmbedFrame({
  src,
  title,
  width,
  height,
  allow,
  allowFullScreen,
  className,
  embedsEnabled = true,
  onEnableEmbeds,
}: ExternalEmbedFrameProps) {
  const [allowedOnce, setAllowedOnce] = useState(false);
  const [prevEmbedsEnabled, setPrevEmbedsEnabled] = useState(embedsEnabled);
  if (prevEmbedsEnabled !== embedsEnabled) {
    setPrevEmbedsEnabled(embedsEnabled);
    if (!embedsEnabled) {
      setAllowedOnce(false);
    }
  }
  const target = parseSafeIframeUrl(src);

  if (!target) {
    return (
      <div className="not-prose my-4 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground">
        <ShieldAlert className="size-4 shrink-0" />
        <span>Blocked unsafe embed (requires a valid external https:// URL).</span>
      </div>
    );
  }

  const shouldRenderFrame = allowedOnce || (embedsEnabled && target.trusted);

  if (!shouldRenderFrame) {
    return (
      <div className="not-prose my-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShieldAlert className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">External embed ({target.hostname})</p>
            <p className="text-xs text-muted-foreground">
              {embedsEnabled
                ? "This domain is not in the trusted embed allowlist."
                : "External embeds are hidden by your preference."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setAllowedOnce(true)}>
            Load embed
          </Button>
          {!embedsEnabled && onEnableEmbeds && (
            <Button type="button" variant="ghost" size="sm" onClick={onEnableEmbeds}>
              Enable all
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <iframe
      src={target.href}
      title={title || `Embedded content from ${target.hostname}`}
      width={width}
      height={height}
      allow={allow}
      allowFullScreen={allowFullScreen}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      className={cn(
        "my-4 w-full max-w-full rounded-lg border border-border bg-muted/20",
        !height && "aspect-video",
        className,
      )}
    />
  );
}
