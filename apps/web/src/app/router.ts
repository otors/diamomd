import { authClient } from "@/lib/auth-client";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "../route-tree.gen";

type Session = typeof authClient.$Infer.Session;

export interface RouterContext {
  auth: { getSession: () => Promise<Session | null> };
}

const auth: RouterContext["auth"] = {
  getSession: async () => (await authClient.getSession()).data ?? null,
};

export const router = createRouter({ routeTree, context: { auth } });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
