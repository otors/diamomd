CREATE TYPE "node_extension" AS ENUM('md', 'base', 'canvas', 'avif', 'bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp', 'flac', 'm4a', 'mp3', 'ogg', 'wav', 'webm', '3gp', 'mkv', 'mov', 'mp4', 'ogv', 'pdf');--> statement-breakpoint
ALTER TABLE "nodes" ADD COLUMN "extension" "node_extension" DEFAULT 'md'::"node_extension" NOT NULL;--> statement-breakpoint
ALTER TABLE "nodes" DROP CONSTRAINT "nodes_parent_id_nodes_id_fkey", ADD CONSTRAINT "nodes_parent_id_nodes_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "nodes"("id");--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_name_not_empty" CHECK ("name" <> '');--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_display_name_not_empty" CHECK ("display_name" <> '');--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_name_nfc" CHECK ("name" IS NFC NORMALIZED);--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_display_name_nfc" CHECK ("display_name" IS NFC NORMALIZED);--> statement-breakpoint
ALTER TABLE "nodes" ADD CONSTRAINT "nodes_name_matches_extension" CHECK ("extension" = 'md' OR "name" LIKE ('%.' || "extension"::text));