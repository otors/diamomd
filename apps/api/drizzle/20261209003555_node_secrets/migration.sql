CREATE TYPE "node_secret_level" AS ENUM('read', 'write');--> statement-breakpoint
CREATE TABLE "node_secrets" (
	"node_id" uuid,
	"level" "node_secret_level",
	"hash" text NOT NULL,
	"secret_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "node_secrets_pkey" PRIMARY KEY("node_id","level")
);
--> statement-breakpoint
ALTER TABLE "node_secrets" ADD CONSTRAINT "node_secrets_node_id_node_access_settings_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "node_access_settings"("node_id") ON DELETE CASCADE;