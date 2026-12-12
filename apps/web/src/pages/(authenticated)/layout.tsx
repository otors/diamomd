import { isLocalPath } from "@/pages/(auth)/-components/form-helpers";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/(authenticated)")({
  beforeLoad: async ({ context, location }) => {
    const session = await context.auth.getSession();
    if (!session) {
      throw redirect({ to: "/signin", search: { redirect: location.href } });
    }
    if (!session.user.username) {
      throw redirect({
        to: "/googleauth",
        search: isLocalPath(location.href) ? { redirect: location.href } : {},
      });
    }
  },
  component: Outlet,
});
