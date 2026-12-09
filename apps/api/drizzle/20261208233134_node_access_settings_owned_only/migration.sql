CREATE FUNCTION "node_access_settings_owned_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "nodes" WHERE "id" = NEW."node_id" AND "owner_id" IS NOT NULL) THEN
		RAISE EXCEPTION 'Node % has no owner and cannot have access settings', NEW."node_id"
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "node_access_settings_owned_only"
BEFORE INSERT OR UPDATE OF "node_id" ON "node_access_settings"
FOR EACH ROW EXECUTE FUNCTION "node_access_settings_owned_only"();
