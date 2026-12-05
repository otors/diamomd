import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { generatedAvatar } from "@/lib/generated-avatar";
import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

export function UserAvatar({
  username,
  fallbackClassName,
  ...props
}: { username: string; fallbackClassName?: string } & Omit<ComponentProps<typeof Avatar>, "children">) {
  const { initials, hue } = generatedAvatar(username);

  return (
    <Avatar {...props}>
      <AvatarFallback
        className={cn("font-semibold text-white", fallbackClassName)}
        style={{ backgroundColor: `oklch(0.55 0.15 ${hue})` }}
      >
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
