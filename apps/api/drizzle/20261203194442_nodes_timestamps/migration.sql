ALTER TABLE "nodes" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "nodes" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;