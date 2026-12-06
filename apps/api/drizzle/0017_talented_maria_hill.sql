ALTER TABLE "ad_leases" ADD COLUMN "variant_id" uuid;--> statement-breakpoint
ALTER TABLE "ad_leases" ADD COLUMN "cpi_micro" bigint;--> statement-breakpoint
ALTER TABLE "ad_leases" ADD COLUMN "duration_sec" integer;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN "rotated_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "ad_leases_open_campaign_idx" ON "ad_leases" USING btree ("campaign_id","consumed_at","expires_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_token_idx" ON "auth_sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_variants_campaign_label_uidx" ON "campaign_variants" USING btree ("campaign_id","label");--> statement-breakpoint
CREATE INDEX "impressions_lease_idx" ON "impressions" USING btree ("lease_id");