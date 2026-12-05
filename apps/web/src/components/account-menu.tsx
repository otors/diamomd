import { useSignOut } from "@/app/hooks/use-sign-out";
import { authClient } from "@/lib/auth-client";
import { userLabel } from "@/lib/user-display";
import { Link } from "@tanstack/react-router";
import { LogOut, Settings, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { NavigationMenuLink } from "./ui/navigation-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import { UserAvatar } from "./user-avatar";

export function AccountMenu() {
  const { data: session, isPending } = authClient.useSession();
  const { signOut, pending, error } = useSignOut();

  if (isPending) return null;

  if (!session) {
    return <NavigationMenuLink render={<Link to="/signin" />}>Account</NavigationMenuLink>;
  }

  const label = userLabel(session.user);

  return (
    <DropdownMenu>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                aria-label={`Account, signed in as ${label}`}
                className="inline-grid rounded-md p-2 text-sm transition-all outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-1 data-popup-open:bg-muted"
              >
                <span aria-hidden className="invisible col-start-1 row-start-1 flex items-center gap-1.5 pe-8">
                  Account
                  <span className="size-2" />
                </span>
                <span className="col-start-1 row-start-1 flex w-0 min-w-full items-center gap-1.5">
                  <UserAvatar username={session.user.username ?? label} size="sm" fallbackClassName="text-[0.625rem]" />
                  <span className="truncate">{label}</span>
                </span>
              </DropdownMenuTrigger>
            }
          />
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <DropdownMenuContent align="end" className="w-auto">
        {session.user.username && (
          <DropdownMenuItem render={<Link to="/u/$username" params={{ username: session.user.username }} />}>
            <User aria-hidden />
            Profile
          </DropdownMenuItem>
        )}
        <DropdownMenuItem render={<Link to="/settings" />}>
          <Settings aria-hidden />
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" closeOnClick={false} disabled={pending} onClick={() => void signOut()}>
          <LogOut aria-hidden />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
        {error && (
          <p role="alert" className="max-w-56 px-2 py-1.5 text-xs text-destructive">
            {error}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
