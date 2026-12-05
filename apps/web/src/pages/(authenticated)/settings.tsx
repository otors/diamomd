import { MainHeader } from "@/components/main-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/app/hooks/use-sign-out";
import { authClient } from "@/lib/auth-client";
import { userInitial, userLabel } from "@/lib/user-display";
import { createFileRoute } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

export const Route = createFileRoute("/(authenticated)/settings")({
  component: SettingsPage,
  head: () => ({ meta: [{ title: "Settings | Diamo.md" }] }),
});

function SignOutButton() {
  const { signOut, pending, error } = useSignOut();

  return (
    <div className="ms-auto flex flex-col items-end gap-1">
      <Button variant="outline" onClick={() => void signOut()} disabled={pending}>
        <LogOut data-icon="inline-start" aria-hidden />
        {pending ? "Signing out…" : "Sign out"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function SettingsPage() {
  const { data: session } = authClient.useSession();
  if (!session) return null;
  const { user } = session;

  return (
    <>
      <MainHeader />
      <main className="min-h-screen py-22.5 bg-background">
        <div className="mx-auto w-280 max-w-[90%] flex items-center gap-4 pt-10">
          <Avatar size="lg">
            {user.image && <AvatarImage src={user.image} alt="" />}
            <AvatarFallback>{userInitial(user)}</AvatarFallback>
          </Avatar>
          <div className="flex flex-col">
            <h1 className="font-semibold text-2xl">{userLabel(user)}</h1>
            {user.username && <p className="text-muted-foreground">@{user.username}</p>}
            <p className="text-sm text-muted-foreground">{user.email}</p>
          </div>
          <SignOutButton />
        </div>
      </main>
    </>
  );
}
