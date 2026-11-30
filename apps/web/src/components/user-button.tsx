import { Link } from "@tanstack/react-router";
import { authClient } from "@/lib/auth-client";
import { userInitial, userLabel } from "@/lib/user-display";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Button } from "./ui/button";
import { NavigationMenuLink } from "./ui/navigation-menu";

export function UserButton() {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) return null;

  if (!session) {
    return <NavigationMenuLink render={<Link to="/signin" />}>Account</NavigationMenuLink>;
  }

  const label = userLabel(session.user);

  return (
    <Button
      nativeButton={false}
      variant="secondary"
      size="sm"
      className="max-w-48 ps-1"
      render={<Link to="/profile" aria-label={`Your profile, ${label}`} />}
    >
      <Avatar size="sm">
        {session.user.image && <AvatarImage src={session.user.image} alt="" />}
        <AvatarFallback>{userInitial(session.user)}</AvatarFallback>
      </Avatar>
      <span className="truncate">{label}</span>
    </Button>
  );
}
