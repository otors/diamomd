import type { Treasure, UserProfileResponse } from "@diamomd/shared/users";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Gem, Plus } from "lucide-react";
import { useUserProfile } from "@/app/hooks/use-user-profile";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { GemBackground } from "@/components/gem-background";
import { MainHeader } from "@/components/main-header";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export const Route = createFileRoute("/(app)/u/$username/")({
  component: UserPage,
  head: ({ params }) => ({ meta: [{ title: `${params.username} | Diamo.md` }] }),
});

const createdDate = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

function NewTreasureButton() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<span tabIndex={0} />}>
          <Button size="sm" disabled>
            <Plus data-icon="inline-start" aria-hidden />
            New Treasure
          </Button>
        </TooltipTrigger>
        <TooltipContent>Coming soon</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function TreasureRow({ username, treasure }: { username: string; treasure: Treasure }) {
  return (
    <li className="flex items-center justify-between gap-4 border-b border-border bg-background/80 py-4 last:border-b-0">
      <Link
        to="/u/$username/$"
        params={{ username, _splat: treasure.displayName }}
        className="flex min-w-0 items-center gap-2 font-semibold text-primary hover:underline"
      >
        <Gem className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{treasure.displayName}</span>
      </Link>
      <span className="shrink-0 text-sm text-muted-foreground">
        Created {createdDate.format(new Date(treasure.createdAt))}
      </span>
    </li>
  );
}

function UserProfile({ profile }: { profile: UserProfileResponse }) {
  const { user, treasures, canCreateTreasure } = profile;

  return (
    <div className="mx-auto flex w-280 max-w-[90%] flex-col gap-10 pt-10 md:flex-row md:items-start">
      <aside className="flex shrink-0 flex-col gap-4 md:w-64">
        <UserAvatar
          username={user.username}
          className="size-40 outline-2 outline-ring md:size-64"
          fallbackClassName="text-6xl"
        />
        <h1 className="text-2xl font-semibold break-all">{user.displayUsername}</h1>
      </aside>
      <section
        className="relative flex min-h-96 min-w-0 flex-1 flex-col gap-2 overflow-hidden"
        aria-labelledby="treasures-heading"
      >
        {/* GemBackground keeps gems out of its top 96px (room for the fixed site header); start it 96px higher so that band is clipped away. */}
        <div className="absolute inset-x-0 -top-24 bottom-0">
          <GemBackground />
        </div>
        <div className="relative z-10 flex items-center justify-between gap-4 border-b border-border bg-background/80 pb-3">
          <h2 id="treasures-heading" className="text-lg font-semibold">
            Treasures
          </h2>
          {canCreateTreasure && <NewTreasureButton />}
        </div>
        {treasures.length === 0 ? (
          <p className="relative z-10 py-8 text-center text-sm text-muted-foreground">No Treasures yet.</p>
        ) : (
          <ul className="relative z-10">
            {treasures.map((treasure) => (
              <TreasureRow key={treasure.id} username={user.username} treasure={treasure} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function UserPage() {
  const { username } = Route.useParams();
  const state = useUserProfile(username);

  if (state.status === "not_found") return <NotFoundPage />;

  return (
    <>
      <MainHeader />
      <main className="min-h-screen bg-background py-22.5">
        {state.status === "ready" && <UserProfile profile={state.profile} />}
        {state.status === "error" && (
          <div className="mx-auto flex w-280 max-w-[90%] flex-col items-center gap-3 pt-20 text-center" role="alert">
            <p className="text-sm text-muted-foreground">{state.message}</p>
            <Button variant="outline" size="sm" onClick={state.retry}>
              Try again
            </Button>
          </div>
        )}
      </main>
    </>
  );
}
