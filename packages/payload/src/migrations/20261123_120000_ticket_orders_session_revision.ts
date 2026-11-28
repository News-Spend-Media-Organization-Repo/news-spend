import type { MigrateDownArgs, MigrateUpArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

/**
 * A checkout retry must send the same session revision, so the row records it.
 * Idempotent because a database may already have run this branch's later
 * migration or none at all.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "ticket_orders" ADD COLUMN IF NOT EXISTS "session_revision" varchar;`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "ticket_orders" DROP COLUMN IF EXISTS "session_revision";`);
}
