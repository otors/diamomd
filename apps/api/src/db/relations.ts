import { defineRelationsPart } from "drizzle-orm";
import schema from "./schema.js";
import { authRelations } from "./schema/auth/relations.js";
import { nodesRelations } from "./schema/nodes/relations.js";

export const mainPart = defineRelationsPart(schema);

export const relations = { ...mainPart, ...authRelations, ...nodesRelations };

export default relations;
