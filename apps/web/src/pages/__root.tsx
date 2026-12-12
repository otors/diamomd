import type { RouterContext } from "@/app/router";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { authClient } from "@/lib/auth-client";
import { isLocalPath } from "@/pages/(auth)/-components/form-helpers";
import { HeadContent, Outlet, createRootRouteWithContext, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
  notFoundComponent: NotFoundPage,
});

function UsernameSetupGuard() {
  const { data: session } = authClient.useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const href = useRouterState({ select: (s) => s.location.href });
  const navigate = useNavigate();

  useEffect(() => {
    if (!session || session.user.username) return;
    if (pathname === "/googleauth") return;
    const search = isLocalPath(href) && pathname !== "/signin" && pathname !== "/signup" ? { redirect: href } : {};
    void navigate({ to: "/googleauth", search, replace: true });
  }, [session, pathname, href, navigate]);

  return null;
}

function RootComponent() {
  return (
    <>
      <HeadContent />
      <UsernameSetupGuard />
      <Outlet />
    </>
  );
}
