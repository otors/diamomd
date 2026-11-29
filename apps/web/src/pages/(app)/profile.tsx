import { MainHeader } from "@/components/main-header";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { authClient } from "@/lib/auth-client";
import { userInitial, userLabel } from "@/lib/user-display";
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/profile")({
  beforeLoad: async () => {
    const { data } = await authClient.getSession();
    if (!data) throw redirect({ to: "/signin" });
  },
  component: ProfilePage,
  head: () => ({ meta: [{ title: "Profile | Diamo.md" }] }),
});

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
        </div>
      </main>
    </>
  );
}
