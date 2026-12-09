CREATE TYPE "node_allowlist_level" AS ENUM('read', 'write');--> statement-breakpoint
CREATE TABLE "node_allowlist_entries" (
	"node_id" uuid,
	"user_id" uuid,
	"level" "node_allowlist_level",
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "node_allowlist_entries_pkey" PRIMARY KEY("node_id","user_id","level")
);
--> statement-breakpoint
ALTER TABLE "node_allowlist_entries" ADD CONSTRAINT "node_allowlist_entries_PwLwXTNXkpxh_fkey" FOREIGN KEY ("node_id") REFERENCES "node_access_settings"("node_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "node_allowlist_entries" ADD CONSTRAINT "node_allowlist_entries_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;