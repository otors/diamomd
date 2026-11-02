import { defineRelationsPart } from "drizzle-orm";
import { users } from "../auth/users.js";
import { nodeContent } from "./content.js";
import { nodes } from "./nodes.js";

export const nodesRelations = defineRelationsPart({ users, nodes, node_content: nodeContent }, (r) => ({
  nodes: {
    owner: r.one.users({
      from: r.nodes.ownerId,
      to: r.users.id,
    }),
    content: r.one.node_content({
      from: r.nodes.id,
      to: r.node_content.nodeId,
      optional: true,
    }),
    children: r.many.nodes({
      from: r.nodes.id,
      to: r.nodes.parentId,
    }),
    parent: r.one.nodes({
      from: r.nodes.parentId,
      to: r.nodes.id,
      optional: true,
    }),
  },
}));
