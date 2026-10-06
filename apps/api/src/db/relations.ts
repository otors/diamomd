import * as schema from "@/db/schema/index.js";
import { defineRelations } from "drizzle-orm";

export default defineRelations(schema);
