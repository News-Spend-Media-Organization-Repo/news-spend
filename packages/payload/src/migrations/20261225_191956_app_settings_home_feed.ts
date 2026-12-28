import type { MigrateDownArgs, MigrateUpArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "app_settings" ADD COLUMN "home_feed_show_events" boolean DEFAULT true;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_events_after" numeric DEFAULT 3;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_show_related" boolean DEFAULT true;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_related_after" numeric DEFAULT 6;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_show_books" boolean DEFAULT true;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_books_after" numeric DEFAULT 9;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_show_promo_videos" boolean DEFAULT true;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_first_ad_after" numeric DEFAULT 3;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_stories_between_ads" numeric DEFAULT 2;
  ALTER TABLE "app_settings" ADD COLUMN "home_feed_partner_ad_share" numeric DEFAULT 65;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "app_settings" DROP COLUMN "home_feed_show_events";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_events_after";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_show_related";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_related_after";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_show_books";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_books_after";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_show_promo_videos";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_first_ad_after";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_stories_between_ads";
  ALTER TABLE "app_settings" DROP COLUMN "home_feed_partner_ad_share";`)
}
