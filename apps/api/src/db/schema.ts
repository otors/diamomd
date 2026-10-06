import { accounts } from "./schema/auth/accounts.js";
import { sessions } from "./schema/auth/sessions.js";
import { users } from "./schema/auth/users.js";
import { verifications } from "./schema/auth/verifications.js";

export const schema = { accounts, sessions, users, verifications };

export default schema;
