import type { MigrateDownArgs, MigrateUpArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

// The constraint renames come with Payload 3.97, which shortens long foreign
// key names differently. IF EXISTS, because this runs at startup and a missing
// old name must not stop the service.

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "partner_content_blocks_promo_video_source" DROP CONSTRAINT IF EXISTS "partner_content_blocks_promo_video_source_thumbnail_id_media_id_fk";
  
  ALTER TABLE "promotion_media_blocks_promo_video_source" DROP CONSTRAINT IF EXISTS "promotion_media_blocks_promo_video_source_thumbnail_id_media_id_fk";
  
  ALTER TABLE "app_settings" ADD COLUMN "features_events" boolean DEFAULT false;
  ALTER TABLE "partner_content_blocks_promo_video_source" ADD CONSTRAINT "partner_content_blocks_promo_video_source_thumbnail_1b97ca2e_fk" FOREIGN KEY ("thumbnail_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "promotion_media_blocks_promo_video_source" ADD CONSTRAINT "promotion_media_blocks_promo_video_source_thumbnail_7aaebffc_fk" FOREIGN KEY ("thumbnail_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "partner_content_blocks_promo_video_source" DROP CONSTRAINT IF EXISTS "partner_content_blocks_promo_video_source_thumbnail_1b97ca2e_fk";
  
  ALTER TABLE "promotion_media_blocks_promo_video_source" DROP CONSTRAINT IF EXISTS "promotion_media_blocks_promo_video_source_thumbnail_7aaebffc_fk";
  
  ALTER TABLE "partner_content_blocks_promo_video_source" ADD CONSTRAINT "partner_content_blocks_promo_video_source_thumbnail_id_media_id_fk" FOREIGN KEY ("thumbnail_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "promotion_media_blocks_promo_video_source" ADD CONSTRAINT "promotion_media_blocks_promo_video_source_thumbnail_id_media_id_fk" FOREIGN KEY ("thumbnail_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "app_settings" DROP COLUMN "features_events";`)
}
