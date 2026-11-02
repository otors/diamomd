import { accounts } from "./schema/auth/accounts.js";
import { sessions } from "./schema/auth/sessions.js";
import { users } from "./schema/auth/users.js";
import { verifications } from "./schema/auth/verifications.js";
import { nodeContent } from "./schema/nodes/content.js";
import { nodes } from "./schema/nodes/nodes.js";

const authSchema = { accounts, sessions, users, verifications };
const nodesSchema = { nodes, nodeContent };

export const schema = { ...authSchema, ...nodesSchema };

export { accounts, sessions, users, verifications, nodeContent, nodes };
export { nodeExtension } from "./schema/nodes/extensions.js";

export default schema;
