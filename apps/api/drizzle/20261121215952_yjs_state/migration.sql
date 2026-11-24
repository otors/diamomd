ALTER TABLE "node_content" ADD COLUMN "yjs_state" bytea;--> statement-breakpoint
ALTER TABLE "node_content" ADD COLUMN "is_empty" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "node_content" ADD COLUMN "last_activity_at" timestamp with time zone;--> statement-breakpoint
UPDATE "node_content" SET "is_empty" = "plain_text" ~ '^[[:space:]]*$';
