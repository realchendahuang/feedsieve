CREATE TABLE "account_alias_claims" (
	"x_user_id" text NOT NULL,
	"alias_handle" text NOT NULL,
	"installation_id" text NOT NULL,
	"ip_net" text,
	"created_at" bigint NOT NULL,
	CONSTRAINT "account_alias_claims_x_user_id_alias_handle_installation_id_pk" PRIMARY KEY("x_user_id","alias_handle","installation_id")
);
--> statement-breakpoint
ALTER TABLE "ip_usage" ALTER COLUMN "day" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "ai_account_verdicts" ADD COLUMN "submitter_net" text;--> statement-breakpoint
ALTER TABLE "ai_account_verdicts" ADD COLUMN "reply_hashes" text;--> statement-breakpoint
ALTER TABLE "ai_account_votes" ADD COLUMN "ip_net" text;--> statement-breakpoint
ALTER TABLE "ip_usage" ADD COLUMN "rescues_day" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ip_usage" ADD COLUMN "rescues_today" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ip_usage" ADD COLUMN "ai_votes_day" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ip_usage" ADD COLUMN "ai_votes_today" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "ip_net" text;--> statement-breakpoint
ALTER TABLE "rescues" ADD COLUMN "ip_net" text;--> statement-breakpoint
CREATE INDEX "idx_account_alias_claims_installation_alias" ON "account_alias_claims" USING btree ("installation_id","alias_handle");--> statement-breakpoint
ALTER TABLE "ai_account_verdicts" ADD CONSTRAINT "ck_ai_account_verdicts_reply_hashes" CHECK ("ai_account_verdicts"."reply_hashes" is null or jsonb_typeof("ai_account_verdicts"."reply_hashes"::jsonb) = 'object');