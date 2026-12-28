import {
  type MigrateDownArgs,
  type MigrateUpArgs,
  sql,
} from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_opportunity_sources_source_type" AS ENUM('feed', 'website');
  CREATE TYPE "public"."enum_opportunities_review_status" AS ENUM('not-required', 'pending', 'approved', 'rejected');
  ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'discoverOpportunities' BEFORE 'cleanupAnonymousUsers';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'discoverOpportunities' BEFORE 'cleanupAnonymousUsers';
  CREATE TABLE "opportunity_settings_discovery_queries" (
  	"_order" integer NOT NULL,
  	"_parent_id" uuid NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"category" varchar NOT NULL,
  	"query" varchar NOT NULL
  );
  
  ALTER TABLE "opportunity_sources" ADD COLUMN "source_type" "enum_opportunity_sources_source_type" DEFAULT 'feed';
  ALTER TABLE "opportunities" ADD COLUMN "review_status" "enum_opportunities_review_status" DEFAULT 'not-required';
  ALTER TABLE "opportunities" ADD COLUMN "extraction" jsonb;
  ALTER TABLE "opportunities" ADD COLUMN "alternate_urls" jsonb DEFAULT '[]'::jsonb;
  ALTER TABLE "opportunities" ADD COLUMN "content_hash" varchar;
  ALTER TABLE "opportunities" ADD COLUMN "last_checked_at" timestamp(3) with time zone;
  ALTER TABLE "opportunity_settings" ADD COLUMN "ai_discovery_enabled" boolean DEFAULT false;
  ALTER TABLE "opportunity_settings" ADD COLUMN "discovery_interval_hours" numeric DEFAULT 6 NOT NULL;
  ALTER TABLE "opportunity_settings" ADD COLUMN "max_pages_per_run" numeric DEFAULT 10 NOT NULL;
  ALTER TABLE "opportunity_settings" ADD COLUMN "auto_publish_official" boolean DEFAULT false;
  ALTER TABLE "opportunity_settings" ADD COLUMN "last_discovery_at" timestamp(3) with time zone;
  ALTER TABLE "opportunity_settings" ADD COLUMN "last_discovery_report" varchar;
  ALTER TABLE "opportunity_settings" ADD COLUMN "discovery_cursor" numeric;
  ALTER TABLE "opportunity_settings_discovery_queries" ADD CONSTRAINT "opportunity_settings_discovery_queries_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."opportunity_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "opportunity_settings_discovery_queries_order_idx" ON "opportunity_settings_discovery_queries" USING btree ("_order");
  CREATE INDEX "opportunity_settings_discovery_queries_parent_id_idx" ON "opportunity_settings_discovery_queries" USING btree ("_parent_id");
  CREATE INDEX "opportunities_review_status_idx" ON "opportunities" USING btree ("review_status");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "opportunity_settings_discovery_queries" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "opportunity_settings_discovery_queries" CASCADE;
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'sendScheduledNotification', 'sendCommentLikeNotification', 'sendModerationDigest', 'sendUrgentModerationAlert', 'checkPushReceipts', 'processGiveaway', 'processOpportunities', 'cleanupAnonymousUsers', 'pruneNewsAnalytics', 'prunePartnerContentEvents', 'generateVideoThumbnail', 'deleteVideoThumbTemp', 'cleanupAuditLogs', 'schedulePublish');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'sendScheduledNotification', 'sendCommentLikeNotification', 'sendModerationDigest', 'sendUrgentModerationAlert', 'checkPushReceipts', 'processGiveaway', 'processOpportunities', 'cleanupAnonymousUsers', 'pruneNewsAnalytics', 'prunePartnerContentEvents', 'generateVideoThumbnail', 'deleteVideoThumbTemp', 'cleanupAuditLogs', 'schedulePublish');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "opportunities_review_status_idx";
  ALTER TABLE "opportunity_sources" DROP COLUMN "source_type";
  ALTER TABLE "opportunities" DROP COLUMN "review_status";
  ALTER TABLE "opportunities" DROP COLUMN "extraction";
  ALTER TABLE "opportunities" DROP COLUMN "alternate_urls";
  ALTER TABLE "opportunities" DROP COLUMN "content_hash";
  ALTER TABLE "opportunities" DROP COLUMN "last_checked_at";
  ALTER TABLE "opportunity_settings" DROP COLUMN "ai_discovery_enabled";
  ALTER TABLE "opportunity_settings" DROP COLUMN "discovery_interval_hours";
  ALTER TABLE "opportunity_settings" DROP COLUMN "max_pages_per_run";
  ALTER TABLE "opportunity_settings" DROP COLUMN "auto_publish_official";
  ALTER TABLE "opportunity_settings" DROP COLUMN "last_discovery_at";
  ALTER TABLE "opportunity_settings" DROP COLUMN "last_discovery_report";
  ALTER TABLE "opportunity_settings" DROP COLUMN "discovery_cursor";
  DROP TYPE "public"."enum_opportunity_sources_source_type";
  DROP TYPE "public"."enum_opportunities_review_status";`)
}
