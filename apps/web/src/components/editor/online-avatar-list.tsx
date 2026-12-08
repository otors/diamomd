import { useOnlineUsers } from "@/app/hooks/use-online-users";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DEFAULT_DISPLAY_NAME, type AwarenessSource, type OnlineUser } from "@/lib/collab/online-users";
import { GEM_ADJECTIVES, GEM_NAMES } from "@/lib/collab/user-identity";
import { getAnonymousAnimalIcon } from "./anonymous-animal-icons";

const GEM_ADJECTIVE_SET = new Set<string>(GEM_ADJECTIVES);
const GEM_NAME_SET = new Set<string>(GEM_NAMES);

export const MAX_VISIBLE = 4;

export function getAvatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
}

export function formatUserLabel(user: OnlineUser): string {
  return user.isLocal ? `${user.name} (you)` : user.name;
}

export function isAnonymousUser(user: OnlineUser): boolean {
  if (user.name === DEFAULT_DISPLAY_NAME) return true;
  const parts = user.name.trim().split(/\s+/);
  return parts.length === 2 && GEM_ADJECTIVE_SET.has(parts[0]) && GEM_NAME_SET.has(parts[1]);
}

export function OnlineAvatarListView({ users }: { users: OnlineUser[] }) {
  if (users.length === 0) return null;

  const visibleUsers = users.slice(0, MAX_VISIBLE);
  const overflowUsers = users.slice(MAX_VISIBLE);
  const overflowLabel = `${overflowUsers.length} more online ${overflowUsers.length === 1 ? "user" : "users"}`;

  return (
    <TooltipProvider>
      <AvatarGroup role="list" aria-label="Online users" className="shrink-0">
        {visibleUsers.map((user) => {
          const label = formatUserLabel(user);
          return (
            <div key={user.clientId} role="listitem" className="inline-flex">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={label}
                      className="rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                    />
                  }
                >
                  <Avatar size="default">
                    <AvatarFallback style={{ backgroundColor: user.color }} className="font-medium text-white">
                      {isAnonymousUser(user) ? getAnonymousAnimalIcon(user.clientId) : getAvatarInitials(user.name)}
                    </AvatarFallback>
                  </Avatar>
                </TooltipTrigger>
                <TooltipContent side="bottom">{label}</TooltipContent>
              </Tooltip>
            </div>
          );
        })}

        {overflowUsers.length > 0 && (
          <div role="listitem" className="inline-flex">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={overflowLabel}
                    className="rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                  />
                }
              >
                <AvatarGroupCount>+{overflowUsers.length}</AvatarGroupCount>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-64 w-52 overflow-y-auto">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>More online ({overflowUsers.length})</DropdownMenuLabel>
                  {overflowUsers.map((user) => (
                    <DropdownMenuItem key={user.clientId} className="gap-2">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: user.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{formatUserLabel(user)}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </AvatarGroup>
    </TooltipProvider>
  );
}

/** Displays online collaborators from Yjs awareness as an avatar group in the note header. */
export function OnlineAvatarList({ awareness }: { awareness: AwarenessSource | null | undefined }) {
  const users = useOnlineUsers(awareness);
  return <OnlineAvatarListView users={users} />;
}
