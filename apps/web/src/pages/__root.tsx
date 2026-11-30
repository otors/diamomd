import type { RouterContext } from "@/app/router";
import { NotFoundPage } from "@/app/layouts/NotFoundPage";
import { HeadContent, Outlet, createRootRouteWithContext } from "@tanstack/react-router";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
  notFoundComponent: NotFoundPage,
});

function RootComponent() {
  return (
    <>
      <HeadContent />
      <Outlet />
    </>
  );
}
