CREATE TABLE "node_content" (
	"node_id" uuid PRIMARY KEY,
	"plain_text" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" varchar NOT NULL,
	"display_name" varchar NOT NULL,
	"parent_id" uuid,
	"owner_id" uuid,
	CONSTRAINT "nodes_owner_id_parent_id_name_unique" UNIQUE NULLS NOT DISTINCT("owner_id","parent_id","name"),
	CONSTRAINT "nodes_not_own_parent" CHECK ("parent_id" <> "id")
);
--> statement-breakpoint
CREATE INDEX "nodes_parent_id_index" ON "nodes" ("parent_id");--> statement-breakpoint
ALTER TABLE "node_content" ADD CONSTRAINT "node_content_node_id_nodes_id_fkey" FOREIGN KEY ("node_id") REFERENCES "nodes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_parent_id_nodes_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "nodes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_owner_id_users_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE;