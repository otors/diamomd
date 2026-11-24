ALTER TABLE "nodes" ADD COLUMN "is_folder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "nodes" SET "is_folder" = true WHERE "id" IN (SELECT DISTINCT "parent_id" FROM "nodes" WHERE "parent_id" IS NOT NULL);
