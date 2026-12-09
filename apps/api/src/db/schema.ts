import { accounts } from "./schema/auth/accounts.js";
import { sessions } from "./schema/auth/sessions.js";
import { users } from "./schema/auth/users.js";
import { verifications } from "./schema/auth/verifications.js";
import { nodeAccessMode, nodeAccessSettings } from "./schema/nodes/access-settings.js";
import { nodeAllowlistEntries, nodeAllowlistLevel } from "./schema/nodes/allowlists.js";
import { nodeContent } from "./schema/nodes/content.js";
import { nodeExtension, nodes } from "./schema/nodes/nodes.js";
import { nodeSecretLevel, nodeSecrets } from "./schema/nodes/secrets.js";

const authSchema = { accounts, sessions, users, verifications };
const nodesSchema = { nodes, nodeContent, nodeAccessSettings, nodeSecrets, nodeAllowlistEntries };

export const schema = { ...authSchema, ...nodesSchema };

export {
  accounts,
  sessions,
  users,
  verifications,
  nodeAccessMode,
  nodeAccessSettings,
  nodeAllowlistEntries,
  nodeAllowlistLevel,
  nodeContent,
  nodeExtension,
  nodes,
  nodeSecretLevel,
  nodeSecrets,
};

export default schema;
