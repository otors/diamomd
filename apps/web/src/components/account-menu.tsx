import { useSignOut } from "@/app/hooks/use-sign-out";
import { authClient } from "@/lib/auth-client";
import { Link } from "@tanstack/react-router";
import { LogOut, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { NavigationMenuLink } from "./ui/navigation-menu";

export function AccountMenu() {
  const { data: session, isPending } = authClient.useSession();
  const { signOut, pending, error } = useSignOut();

  if (isPending) return null;

  if (!session) {
    return <NavigationMenuLink render={<Link to="/signin" />}>Account</NavigationMenuLink>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Account, signed in"
        className="flex items-center gap-1.5 rounded-md p-2 text-sm transition-all outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-1 data-popup-open:bg-muted"
      >
        Account
        <span aria-hidden className="size-2 rounded-full bg-success" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuItem render={<Link to="/profile" />}>
          <User aria-hidden />
          Profile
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
