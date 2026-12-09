CREATE TYPE "node_access_mode" AS ENUM('public_read', 'public_write', 'private');--> statement-breakpoint
CREATE TABLE "node_access_settings" (
	"node_id" uuid PRIMARY KEY,
	"mode" "node_access_mode" NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "node_access_settings" ADD CONSTRAINT "node_access_settings_node_id_nodes_id_fkey" FOREIGN KEY ("node_id") REFERENCES "nodes"("id") ON DELETE CASCADE;