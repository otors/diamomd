import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/(authenticated)")({
  beforeLoad: async ({ context, location }) => {
    if (!(await context.auth.getSession())) {
      throw redirect({ to: "/signin", search: { redirect: location.href } });
    }
  },
  component: Outlet,
});
