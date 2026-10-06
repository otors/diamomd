import { defineRelationsPart } from "drizzle-orm";
import { accounts } from "./accounts.js";
import { sessions } from "./sessions.js";
import { users } from "./users.js";
import { verifications } from "./verifications.js";

export const authRelations = defineRelationsPart({ users, sessions, accounts, verifications }, (r) => ({
  users: {
    sessions: r.many.sessions({
      from: r.users.id,
      to: r.sessions.userId,
    }),
    accounts: r.many.accounts({
      from: r.users.id,
      to: r.accounts.userId,
    }),
  },
  sessions: {
    user: r.one.users({
      from: r.sessions.userId,
      to: r.users.id,
    }),
  },
  accounts: {
    user: r.one.users({
      from: r.accounts.userId,
      to: r.users.id,
    }),
  },
}));
