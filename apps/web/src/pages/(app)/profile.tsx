import { MainHeader } from "@/components/main-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { describeAuthError, NETWORK_ERROR_MESSAGE } from "@/lib/auth-errors";
import { userInitial, userLabel } from "@/lib/user-display";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/(app)/profile")({
  beforeLoad: async () => {
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/signin" });
  },
  component: ProfilePage,
  head: () => ({ meta: [{ title: "Profile | Diamo.md" }] }),
});

function SignOutButton() {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function signOut() {
    setPending(true);
    setError(undefined);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError(describeAuthError(result.error).message);
        return;
      }
      await navigate({ to: "/" });
    } catch {
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      setPending(false);
    }
  }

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

function ProfilePage() {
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
