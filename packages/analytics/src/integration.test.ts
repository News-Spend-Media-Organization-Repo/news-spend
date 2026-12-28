import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { PgDialect } from "@payloadcms/db-postgres/drizzle/pg-core";
import { SQL } from "bun";
import { needsAttention, pushReport } from "./attention";
import {
  audienceCountries,
  audienceDaily,
  audienceDevices,
  audienceSummary,
  feedbackSummary,
} from "./audience";
import type { AnalyticsDb } from "./db";
import {
  discoverDaily,
  discoverGames,
  discoverItems,
  discoverSections,
  discoverSummary,
} from "./discover";
import { giveawayReport } from "./giveaway";
import {
  newsArticleReport,
  newsDaily,
  newsEngagement,
  newsEventQuality,
  newsPlatforms,
  newsSummary,
  newsSurfaces,
  newsTopArticles,
  newsTopCategories,
} from "./news";
import {
  OUTLIER_MIN_SESSIONS,
  OUTLIER_TAP_THROUGH,
  partnerDaily,
  partnerEventsByItem,
  partnerEventsByPartner,
  partnerEventsDaily,
  partnerEventsOutliers,
  partnerEventsSummary,
  partnerIntegrationSummary,
  partnerPostbackHealth,
  partnerRecentConversions,
  partnerSummary,
} from "./partner";
import {
  pointsBySource,
  pointsConcentration,
  pointsDaily,
  pointsLargeGrants,
  pointsLeaderboard,
  pointsSummary,
} from "./points";
import { resolveRange } from "./range";
import {
  activationByWeek,
  activeDevicesDaily,
  activeDevicesSummary,
  retentionCohorts,
} from "./retention";
import { scopeFor } from "./scope";

/**
 * The reports against a real Postgres, since the stubbed tests prove the SQL is
 * assembled but not that Postgres accepts and answers it.
 *
 * Runs only when TEST_DATABASE_URI points at a database it may write to, and
 * does its work in a schema of its own that it drops afterwards, so a blank
 * database is enough and nothing else in it is touched.
 */
const URL = process.env.TEST_DATABASE_URI;
const NOW = new Date("2026-09-20T10:00:00Z");
const SCHEMA = `analytics_test_${Math.random().toString(36).slice(2, 10)}`;

const A1 = "a0000000-0000-4000-8000-000000000001";
const A2 = "a0000000-0000-4000-8000-000000000002";
const A3 = "a0000000-0000-4000-8000-000000000003";
const CAT_ENERGY = "c0000000-0000-4000-8000-000000000001";
const CAT_SPORT = "c0000000-0000-4000-8000-000000000002";
const P1 = "b0000000-0000-4000-8000-000000000001";
const P2 = "b0000000-0000-4000-8000-000000000002";
const USER = "d0000000-0000-4000-8000-000000000001";

const staff = scopeFor({ collection: "admins", role: "editor" });
const partner1 = scopeFor({
  collection: "admins",
  role: "partner",
  partner: P1,
});
if (!(staff && partner1)) {
  throw new Error("fixture scopes should exist");
}

describe.skipIf(!URL)("reports against a real Postgres", () => {
  let conn: SQL;
  let db: AnalyticsDb;
  const range = resolveRange({ days: 7, now: NOW });

  beforeAll(async () => {
    // One connection, so the search_path set below applies to every statement.
    conn = new SQL(URL as string, { max: 1 });
    const dialect = new PgDialect();
    db = {
      execute: async (query) => {
        const compiled = dialect.sqlToQuery(query);
        const rows = await conn.unsafe(
          compiled.sql,
          compiled.params as never[]
        );
        return { rows: [...rows] };
      },
    };

    await conn.unsafe(`
      CREATE SCHEMA ${SCHEMA};
      SET search_path TO ${SCHEMA};
      CREATE TYPE enum_news_analytics_event AS ENUM('impression','view','read','like','dislike','share','comment');
      CREATE TYPE enum_news_analytics_platform AS ENUM('android','ios','web');
      CREATE TYPE enum_partner_conversions_status AS ENUM('clicked','converted','awarded','failed');
      CREATE TYPE enum_shop_analytics_type AS ENUM('view','click');
      CREATE TYPE enum_push_tokens_device_type AS ENUM('ios','android','web');
      CREATE TABLE categories (id uuid PRIMARY KEY, title varchar NOT NULL);
      CREATE TABLE news (id uuid PRIMARY KEY, title varchar, slug varchar, published_at timestamptz, category_id uuid);
      CREATE TABLE news_analytics (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        article_id uuid NOT NULL, event enum_news_analytics_event NOT NULL,
        user_id varchar, session_id varchar NOT NULL DEFAULT 's', device_id varchar NOT NULL, event_id varchar,
        platform enum_news_analytics_platform, metadata jsonb, timestamp timestamptz NOT NULL);
      -- Shaped like production, whose enum has no 'postback'.
      CREATE TYPE enum_partners_integration_method AS ENUM('manual','webhook','csv');
      CREATE TABLE partners (
        id uuid PRIMARY KEY, company_name varchar,
        integration_method enum_partners_integration_method);
      CREATE TABLE partner_content (id uuid PRIMARY KEY, title varchar);
      CREATE TABLE partner_conversions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid, partner_id uuid, content_id uuid, click_id varchar NOT NULL,
        status enum_partner_conversions_status NOT NULL DEFAULT 'clicked',
        points_awarded numeric DEFAULT 0, partner_order_id varchar,
        clicked_at timestamptz, converted_at timestamptz, awarded_at timestamptz);
      CREATE TYPE enum_partner_postbacks_outcome AS ENUM('accepted','failed_reported','duplicate','rejected');
      CREATE TABLE partner_postbacks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        partner_id uuid NOT NULL, click_id varchar NOT NULL,
        outcome enum_partner_postbacks_outcome NOT NULL, reason varchar,
        received_at timestamptz NOT NULL);
      CREATE TYPE enum_partner_content_events_event AS ENUM('impression','click','video_start','video_25','video_50','video_75','video_complete');
      CREATE TYPE enum_partner_content_events_platform AS ENUM('android','ios','web');
      CREATE TABLE partner_content_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        content_id uuid NOT NULL, partner_id uuid NOT NULL,
        event enum_partner_content_events_event NOT NULL,
        surface varchar NOT NULL, position numeric,
        user_id varchar, session_id varchar NOT NULL, device_id varchar NOT NULL,
        platform enum_partner_content_events_platform,
        timestamp timestamptz NOT NULL, received_at timestamptz,
        event_id varchar, dedupe_key varchar);
      CREATE TABLE shop_analytics (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        store_id uuid, type enum_shop_analytics_type NOT NULL, session_id varchar, timestamp timestamptz NOT NULL);
      CREATE TABLE users (
        id uuid PRIMARY KEY, is_anonymous boolean, created_at timestamptz NOT NULL,
        last_active timestamptz, _verified boolean NOT NULL DEFAULT FALSE,
        country varchar, verified_country varchar,
        name varchar, username varchar);
      CREATE TYPE enum_activities_action AS ENUM('signUp','read','share','connectBrandAd','surveyTask','pointReversal','ticketPurchase','lottery','dailyLogin','referral','watchLive','musicListeningTime','partnerContentTask');
      CREATE TYPE enum_activities_type AS ENUM('point','badge','reward');
      CREATE TABLE activities (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        type enum_activities_type NOT NULL DEFAULT 'point',
        point numeric, action enum_activities_action, user_id uuid,
        metadata jsonb, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE push_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL, status varchar NOT NULL DEFAULT 'active',
        device_type enum_push_tokens_device_type, app_version varchar);
      CREATE TABLE feedback (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        type varchar NOT NULL, rating numeric NOT NULL, created_at timestamptz NOT NULL);
      CREATE TYPE enum_comments_moderation_status AS ENUM('visible','hidden');
      CREATE TYPE enum_content_reports_status AS ENUM('pending','resolved','dismissed');
      CREATE TYPE enum_identity_checks_status AS ENUM('Not Started','In Progress','In Review','Approved','Declined','Abandoned','Expired');
      CREATE TYPE enum_notification_deliveries_status AS ENUM('pending','delivered','opened','failed');
      CREATE TYPE enum_giveaway_account_flags_trust_status AS ENUM('ok','suspicious','disqualified');
      CREATE TABLE comments (id uuid PRIMARY KEY, moderation_status enum_comments_moderation_status NOT NULL DEFAULT 'visible');
      CREATE TABLE content_reports (id uuid PRIMARY KEY, status enum_content_reports_status NOT NULL DEFAULT 'pending');
      CREATE TABLE identity_checks (id uuid PRIMARY KEY, status enum_identity_checks_status NOT NULL DEFAULT 'Not Started');
      CREATE TABLE giveaway_account_flags (id uuid PRIMARY KEY, trust_status enum_giveaway_account_flags_trust_status NOT NULL DEFAULT 'suspicious', reviewed_by_id uuid);
      CREATE TABLE notifications (id uuid PRIMARY KEY, title varchar, sent_at timestamptz);
      CREATE TABLE notification_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        notification_id uuid NOT NULL, status enum_notification_deliveries_status NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE witness_reports (id uuid PRIMARY KEY, created_at timestamptz NOT NULL);
      CREATE TYPE enum_giveaway_tickets_status AS ENUM('valid','cancelled','refunded','reversed','unpaid','fraudulent');
      CREATE TYPE enum_giveaway_engagements_source AS ENUM('partner','google');
      CREATE TYPE enum_giveaway_engagements_type AS ENUM('boost','featured_offer');
      CREATE TYPE enum_giveaway_engagements_completion AS ENUM('completed','incomplete','abandoned','failed');
      CREATE TYPE enum_giveaway_tier AS ENUM('tier1','tier2','tier3');
      CREATE TYPE enum_giveaway_winners_claim AS ENUM('unclaimed','claimed','expired','forfeited','disqualified');
      CREATE TYPE enum_giveaway_winners_fulfilment AS ENUM('pending','awaiting_verification','on_hold','in_progress','fulfilled','cancelled');
      CREATE TYPE enum_giveaway_attempt_outcome AS ENUM('sent','already_sent','retryable_failure','permanent_failure','skipped');
      CREATE TABLE giveaways (
        id uuid PRIMARY KEY, name varchar, status varchar NOT NULL DEFAULT 'draft',
        start_date timestamptz NOT NULL, end_date timestamptz NOT NULL,
        total_valid_participants numeric, draw_completed_at timestamptz);
      CREATE TABLE giveaway_tickets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        giveaway_id uuid NOT NULL, user_id uuid NOT NULL, quantity numeric NOT NULL,
        status enum_giveaway_tickets_status NOT NULL DEFAULT 'valid',
        purchased_at timestamptz NOT NULL);
      CREATE TABLE giveaway_engagements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        giveaway_id uuid NOT NULL, user_id uuid NOT NULL,
        type enum_giveaway_engagements_type NOT NULL,
        source enum_giveaway_engagements_source NOT NULL DEFAULT 'partner',
        completion_status enum_giveaway_engagements_completion NOT NULL DEFAULT 'completed',
        completed_at timestamptz NOT NULL);
      CREATE TABLE giveaway_pool_snapshots (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        giveaway_id uuid NOT NULL, tier enum_giveaway_tier NOT NULL,
        candidate_count numeric NOT NULL, locked_at timestamptz NOT NULL);
      CREATE TABLE giveaway_prizes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        giveaway_id uuid NOT NULL, tier enum_giveaway_tier NOT NULL,
        max_units numeric NOT NULL, units_awarded numeric NOT NULL DEFAULT 0);
      CREATE TABLE giveaway_winners (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        giveaway_id uuid NOT NULL, user_id uuid NOT NULL,
        tier enum_giveaway_tier NOT NULL, prize_name varchar,
        claim_status enum_giveaway_winners_claim NOT NULL DEFAULT 'unclaimed',
        fulfilment_status enum_giveaway_winners_fulfilment NOT NULL DEFAULT 'pending',
        selected_at timestamptz NOT NULL);
      CREATE TABLE giveaway_fulfilment_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        winner_id uuid NOT NULL,
        outcome enum_giveaway_attempt_outcome NOT NULL,
        attempted_at timestamptz NOT NULL);

      INSERT INTO categories VALUES ('${CAT_ENERGY}', 'Energy'), ('${CAT_SPORT}', 'Sports');
      INSERT INTO news VALUES
        ('${A1}', 'Fuel price review', 'fuel', '2026-09-12T08:00:00Z', '${CAT_ENERGY}'),
        ('${A2}', 'Squad named', 'squad', '2026-09-12T09:00:00Z', '${CAT_SPORT}'),
        ('${A3}', 'Late news', 'late', '2026-09-12T10:00:00Z', '${CAT_SPORT}');
      INSERT INTO partners (id, company_name, integration_method) VALUES
        ('${P1}', 'Shopwise', 'webhook'), ('${P2}', 'FreshCart', 'manual');
      INSERT INTO partner_content VALUES ('c1000000-0000-4000-8000-000000000001', 'Weekend offer');
    `);

    const ev = (
      article: string,
      event: string,
      at: string,
      opts: { device?: string; platform?: string; meta?: object } = {}
    ) =>
      `('${article}', '${event}', '${opts.device ?? "dev-1"}', ${opts.platform ? `'${opts.platform}'` : "NULL"}, '${JSON.stringify(opts.meta ?? {})}', '${at}')`;
    await conn.unsafe(`
      INSERT INTO news_analytics (article_id, event, device_id, platform, metadata, timestamp) VALUES
        ${[
          // A1, this period
          ev(A1, "impression", "2026-09-19T10:00:00Z", {
            platform: "ios",
            meta: { screen: "HomeFeed" },
          }),
          ev(A1, "impression", "2026-09-19T10:01:00Z", {
            device: "dev-2",
            platform: "android",
            meta: { screen: "HomeTrending" },
          }),
          ev(A1, "impression", "2026-09-20T08:00:00Z", {
            platform: "ios",
            meta: { screen: "HomeRelated" },
          }),
          ev(A1, "impression", "2026-09-20T08:00:00Z", {
            platform: "ios",
            meta: { screen: "Brand new" },
          }),
          ev(A1, "view", "2026-09-19T10:02:00Z", { platform: "ios" }),
          ev(A1, "view", "2026-09-19T10:03:00Z", {
            device: "dev-2",
            platform: "android",
          }),
          ev(A1, "read", "2026-09-19T10:09:00Z", { platform: "ios" }),
          ev(A1, "like", "2026-09-19T10:10:00Z", { platform: "ios" }),
          ev(A1, "share", "2026-09-19T10:11:00Z", {
            platform: "ios",
            meta: { shareMethod: "whatsapp" },
          }),
          ev(A1, "share", "2026-09-19T10:12:00Z", {
            platform: "ios",
            meta: { shareMethod: "whatsapp" },
          }),
          ev(A1, "share", "2026-09-19T10:13:00Z", {
            platform: "ios",
            meta: { shareMethod: "copy" },
          }),
          // 23:30 UTC on the 20th: still the 20th in UTC, already the 21st in Lagos
          ev(A1, "view", "2026-09-20T23:30:00Z", { platform: "web" }),
          // A2, this period
          ev(A2, "impression", "2026-09-18T12:00:00Z", {
            platform: "ios",
            meta: { screen: "HomeFeed" },
          }),
          ev(A2, "view", "2026-09-18T12:01:00Z", { platform: "ios" }),
          ev(A2, "view", "2026-09-18T12:02:00Z", {
            device: "dev-3",
            platform: "ios",
          }),
          ev(A2, "view", "2026-09-18T12:03:00Z", {
            device: "dev-4",
            platform: "ios",
          }),
          // previous period (7 days, 2026-09-07..13) and long ago (outside both)
          ev(A1, "view", "2026-09-10T12:00:00Z", { platform: "ios" }),
          ev(A1, "view", "2026-08-01T12:00:00Z", { platform: "ios" }),
        ].join(",\n")};

      INSERT INTO partner_conversions (user_id, partner_id, content_id, click_id, status, points_awarded, partner_order_id, clicked_at, converted_at, awarded_at) VALUES
        ('${USER}', '${P1}', 'c1000000-0000-4000-8000-000000000001', 'clk-1', 'awarded', 250, 'ORD-1', '2026-09-19T09:00:00Z', '2026-09-19T09:30:00Z', '2026-09-19T09:31:00Z'),
        ('${USER}', '${P1}', NULL, 'clk-2', 'converted', 0, 'ORD-2', '2026-09-19T11:00:00Z', '2026-09-20T07:00:00Z', NULL),
        ('${USER}', '${P1}', NULL, 'clk-3', 'clicked', 0, NULL, '2026-09-20T08:00:00Z', NULL, NULL),
        ('${USER}', '${P1}', NULL, 'clk-4', 'failed', 0, NULL, '2026-09-18T08:00:00Z', NULL, NULL),
        ('${USER}', '${P2}', NULL, 'clk-5', 'awarded', 400, 'ORD-5', '2026-09-19T09:00:00Z', '2026-09-19T09:10:00Z', '2026-09-19T09:11:00Z'),
        ('${USER}', '${P1}', NULL, 'clk-6', 'clicked', 0, NULL, '2026-09-10T08:00:00Z', NULL, NULL);
      INSERT INTO partner_postbacks (partner_id, click_id, outcome, reason, received_at) VALUES
        ('${P1}', 'a1', 'accepted', NULL, '2026-09-19T10:00:00Z'),
        ('${P1}', 'a2', 'accepted', NULL, '2026-09-19T11:00:00Z'),
        ('${P1}', 'f1', 'failed_reported', NULL, '2026-09-18T10:00:00Z'),
        ('${P1}', 'd1', 'duplicate', NULL, '2026-09-19T12:00:00Z'),
        ('${P1}', 'r1', 'rejected', 'signature does not match', '2026-09-19T13:00:00Z'),
        ('${P1}', 'r2', 'rejected', 'signature does not match', '2026-09-19T14:00:00Z'),
        ('${P1}', 'r3', 'rejected', 'missing signature', '2026-09-20T08:00:00Z'),
        ('${P1}', 'old', 'accepted', NULL, '2026-08-01T10:00:00Z'),
        ('${P2}', 'b1', 'accepted', NULL, '2026-09-19T10:00:00Z'),
        ('${P2}', 'b2', 'rejected', 'partner has no webhook secret', '2026-09-19T11:00:00Z');
      INSERT INTO shop_analytics (store_id, type, session_id, timestamp) VALUES
        ('${P1}', 'view', 's1', '2026-09-19T10:00:00Z'), ('${P1}', 'view', 's1', '2026-09-19T10:01:00Z'),
        ('${P1}', 'view', 's2', '2026-09-19T11:00:00Z'), ('${P1}', 'view', NULL, '2026-09-19T12:00:00Z'),
        ('${P1}', 'click', 's1', '2026-09-19T10:02:00Z'), ('${P1}', 'click', NULL, '2026-09-19T12:01:00Z'),
        ('${P2}', 'view', 's1', '2026-09-19T10:00:00Z');

      INSERT INTO users (id, is_anonymous, created_at, last_active, _verified, country, verified_country) VALUES
        ('e0000000-0000-4000-8000-000000000001', FALSE, '2026-09-15T08:00:00Z', '2026-09-19T09:00:00Z', TRUE, 'NG', 'NG'),
        ('e0000000-0000-4000-8000-000000000002', FALSE, '2026-09-10T08:00:00Z', '2026-09-01T08:00:00Z', FALSE, 'GH', NULL),
        ('e0000000-0000-4000-8000-000000000003', FALSE, '2026-08-01T08:00:00Z', '2026-09-18T08:00:00Z', TRUE, NULL, 'US'),
        ('e0000000-0000-4000-8000-000000000004', TRUE, '2026-09-19T08:00:00Z', '2026-09-19T08:00:00Z', FALSE, 'NG', NULL),
        ('e0000000-0000-4000-8000-000000000005', FALSE, '2026-09-19T08:00:00Z', NULL, FALSE, '', NULL);
      INSERT INTO push_tokens (user_id, status, device_type, app_version) VALUES
        ('e0000000-0000-4000-8000-000000000001', 'active', 'ios', '2.4.6'),
        ('e0000000-0000-4000-8000-000000000002', 'inactive', 'android', '2.4.5'),
        ('e0000000-0000-4000-8000-000000000003', 'active', 'android', '2.4.6'),
        ('e0000000-0000-4000-8000-000000000004', 'active', 'ios', '2.4.5'),
        ('e0000000-0000-4000-8000-000000000001', 'active', NULL, '2.4.6');
      INSERT INTO feedback (type, rating, created_at) VALUES
        ('general', 5, '2026-09-16T08:00:00Z'),
        ('general', 3, '2026-09-17T08:00:00Z'),
        ('bug', 2, '2026-09-10T08:00:00Z'),
        ('feature', 1, '2026-09-19T08:00:00Z');

      INSERT INTO comments (id, moderation_status) VALUES
        ('f0000000-0000-4000-8000-000000000001', 'hidden'),
        ('f0000000-0000-4000-8000-000000000002', 'hidden'),
        ('f0000000-0000-4000-8000-000000000003', 'visible');
      INSERT INTO content_reports (id, status) VALUES
        ('f0000000-0000-4000-8000-000000000004', 'pending'),
        ('f0000000-0000-4000-8000-000000000005', 'resolved');
      INSERT INTO identity_checks (id, status) VALUES
        ('f0000000-0000-4000-8000-000000000006', 'In Review'),
        ('f0000000-0000-4000-8000-000000000007', 'In Progress'),
        ('f0000000-0000-4000-8000-000000000008', 'Approved');
      INSERT INTO giveaway_account_flags (id, trust_status, reviewed_by_id) VALUES
        ('f0000000-0000-4000-8000-000000000009', 'suspicious', NULL),
        ('f0000000-0000-4000-8000-000000000010', 'suspicious', 'd0000000-0000-4000-8000-000000000001'),
        ('f0000000-0000-4000-8000-000000000016', 'disqualified', NULL),
        ('f0000000-0000-4000-8000-000000000017', 'ok', NULL),
        ('f0000000-0000-4000-8000-000000000018', 'suspicious', NULL);
      INSERT INTO notifications (id, title, sent_at) VALUES
        ('f0000000-0000-4000-8000-000000000011', 'Morning brief', '2026-09-19T07:00:00Z'),
        ('f0000000-0000-4000-8000-000000000012', 'Old news', '2026-09-10T07:00:00Z'),
        ('f0000000-0000-4000-8000-000000000013', 'Evening', '2026-09-18T07:00:00Z');
      INSERT INTO notification_deliveries (notification_id, status, created_at) VALUES
        ('f0000000-0000-4000-8000-000000000011', 'delivered', '2026-09-19T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000011', 'delivered', '2026-09-19T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000011', 'opened', '2026-09-19T08:00:00Z'),
        ('f0000000-0000-4000-8000-000000000011', 'failed', '2026-09-19T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000013', 'delivered', '2026-09-18T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000013', 'delivered', '2026-09-18T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000013', 'delivered', '2026-09-18T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000012', 'failed', '2026-09-10T07:01:00Z'),
        ('f0000000-0000-4000-8000-000000000012', 'failed', '2026-09-01T07:01:00Z');
      INSERT INTO witness_reports (id, created_at) VALUES
        ('f0000000-0000-4000-8000-000000000014', '2026-09-18T08:00:00Z'),
        ('f0000000-0000-4000-8000-000000000015', '2026-08-01T08:00:00Z');
      INSERT INTO giveaways (id, name, status, start_date, end_date, total_valid_participants, draw_completed_at) VALUES
        ('e1000000-0000-4000-8000-000000000001', 'Weekly draw', 'active', '2026-09-14T08:00:00Z', '2026-09-28T08:00:00Z', 40, NULL),
        ('e1000000-0000-4000-8000-000000000009', 'Scheduled', 'active', '2026-09-22T08:00:00Z', '2026-09-29T08:00:00Z', NULL, NULL);
      INSERT INTO giveaway_tickets (giveaway_id, user_id, quantity, status, purchased_at) VALUES
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 5, 'valid', '2026-09-15T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 3, 'valid', '2026-09-16T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 2, 'valid', '2026-09-19T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 1, 'cancelled', '2026-09-15T09:00:00Z');
      INSERT INTO giveaway_engagements (giveaway_id, user_id, type, source, completion_status, completed_at) VALUES
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 'boost', 'partner', 'completed', '2026-09-15T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 'boost', 'google', 'completed', '2026-09-15T09:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 'featured_offer', 'partner', 'completed', '2026-09-16T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', '${USER}', 'boost', 'partner', 'incomplete', '2026-09-16T09:00:00Z');
      INSERT INTO giveaway_pool_snapshots (giveaway_id, tier, candidate_count, locked_at) VALUES
        ('e1000000-0000-4000-8000-000000000001', 'tier1', 30, '2026-09-19T08:00:00Z'),
        ('e1000000-0000-4000-8000-000000000001', 'tier2', 12, '2026-09-19T08:00:00Z');
      INSERT INTO giveaway_prizes (giveaway_id, tier, max_units, units_awarded) VALUES
        ('e1000000-0000-4000-8000-000000000001', 'tier1', 5, 2),
        ('e1000000-0000-4000-8000-000000000001', 'tier2', 10, 0);
      INSERT INTO giveaway_winners (id, giveaway_id, user_id, tier, prize_name, claim_status, fulfilment_status, selected_at) VALUES
        ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', '${USER}', 'tier1', 'Airtime 1GB', 'unclaimed', 'pending', '2026-09-20T08:00:00Z'),
        ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', '${USER}', 'tier1', 'Airtime 2GB', 'claimed', 'fulfilled', '2026-09-20T07:00:00Z'),
        ('e2000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000001', '${USER}', 'tier2', 'Headphones', 'unclaimed', 'on_hold', '2026-09-19T08:00:00Z'),
        ('e2000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000001', '${USER}', 'tier2', 'Headphones', 'disqualified', 'cancelled', '2026-09-19T07:00:00Z');
      INSERT INTO giveaway_fulfilment_attempts (winner_id, outcome, attempted_at) VALUES
        ('e2000000-0000-4000-8000-000000000001', 'sent', '2026-09-20T09:00:00Z'),
        ('e2000000-0000-4000-8000-000000000001', 'retryable_failure', '2026-09-20T09:30:00Z'),
        ('e2000000-0000-4000-8000-000000000002', 'sent', '2026-09-20T07:30:00Z'),
        ('e2000000-0000-4000-8000-000000000003', 'skipped', '2026-09-19T10:00:00Z'),
        -- a disqualified winner with two attempts: a join to attempts repeats the
        -- winner once per attempt, which a plain count would count twice
        ('e2000000-0000-4000-8000-000000000004', 'skipped', '2026-09-19T11:00:00Z'),
        ('e2000000-0000-4000-8000-000000000004', 'already_sent', '2026-09-19T12:00:00Z');
    `);
  });

  afterAll(async () => {
    await conn.unsafe(`DROP SCHEMA ${SCHEMA} CASCADE`);
    await conn.close();
  });

  it("totals the period and compares it with the one before", async () => {
    const { current, previous } = await newsSummary(db, staff, { range });

    expect(current).toMatchObject({
      impressions: 5,
      views: 6,
      reads: 1,
      likes: 1,
      shares: 3,
      readers: 4,
      // 4 of the 6 views follow an impression from the same device; the other
      // 2 are direct opens. The old definition (views per impression) read 120.
      matchedViews: 4,
      directOpens: 2,
      // 5 impressions on 3 device and article pairs, and each of the 3 was
      // opened. The earlier definitions read 120 (views per impression) and 80.
      exposures: 3,
      clickedExposures: 3,
      ctr: 100,
      readRate: 16.7,
    });
    expect(previous.views).toBe(1);
  });

  it("filters to a platform and to one article", async () => {
    const ios = await newsSummary(db, staff, { range, platform: "ios" });
    const one = await newsSummary(db, staff, { range, articleId: A2 });

    expect(ios.current.views).toBe(4);
    expect(one.current).toMatchObject({ impressions: 1, views: 3, readers: 3 });
  });

  it("fills every day, and puts a late-evening event on the right day for the zone", async () => {
    const utc = await newsDaily(db, staff, { range });
    // Asked at 11:00 on the 21st in Lagos, so the window ends on the 21st.
    const lagos = await newsDaily(db, staff, {
      range: resolveRange({
        days: 7,
        now: new Date("2026-09-21T10:00:00Z"),
        timeZone: "Africa/Lagos",
      }),
    });

    expect(utc).toHaveLength(7);
    expect(utc.find((d) => d.date === "2026-09-20")?.views).toBe(1);
    expect(utc.find((d) => d.date === "2026-09-17")).toEqual({
      date: "2026-09-17",
      impressions: 0,
      views: 0,
      reads: 0,
    });
    // 23:30 UTC on the 20th is 00:30 on the 21st in Lagos: a different day.
    expect(lagos.find((d) => d.date === "2026-09-21")?.views).toBe(1);
    expect(lagos.find((d) => d.date === "2026-09-20")?.views).toBe(0);
  });

  it("groups impressions by surface", async () => {
    expect(await newsSurfaces(db, staff, { range })).toEqual([
      { surface: "HomeFeed", impressions: 2 },
      { surface: "HomeTrending", impressions: 1 },
      { surface: "HomeRelated", impressions: 1 },
      { surface: "other", impressions: 1 },
    ]);
  });

  it("splits views and reads by platform", async () => {
    const platforms = await newsPlatforms(db, staff, { range });

    expect(platforms.find((p) => p.platform === "ios")).toEqual({
      platform: "ios",
      views: 4,
      reads: 1,
    });
    expect(platforms.map((p) => p.platform)).toContain("web");
  });

  it("reports engagement and how it was shared", async () => {
    const e = await newsEngagement(db, staff, { range });

    expect(e).toMatchObject({ likes: 1, shares: 3 });
    expect(e.shareMethods).toEqual([
      { method: "whatsapp", shares: 2 },
      { method: "copy", shares: 1 },
    ]);
  });

  it("ranks articles and categories", async () => {
    const top = await newsTopArticles(db, staff, { range });
    const cats = await newsTopCategories(db, staff, { range });

    // Both have three views; Squad named has three devices to Fuel price
    // review's two, so it ranks first by readers, the default.
    expect(top.map((t) => t.title)).toEqual([
      "Squad named",
      "Fuel price review",
    ]);
    expect(top.find((t) => t.title === "Fuel price review")).toMatchObject({
      category: "Energy",
      views: 3,
      readers: 2,
      publishedAt: "2026-09-12T08:00:00.000Z",
    });
    expect(cats.map((c) => c.category)).toEqual(["Energy", "Sports"]);
  });

  it("counts a view toward click-through only when its device saw the article first", async () => {
    // A period of its own, so the fixtures above are not disturbed.
    const earlier = resolveRange({
      days: 7,
      now: new Date("2026-07-31T10:00:00Z"),
    });
    await conn.unsafe(`
      INSERT INTO news_analytics (article_id, event, device_id, timestamp) VALUES
        ('${A1}', 'impression', 'm-a', '2026-07-30T10:00:00Z'),
        ('${A1}', 'view',       'm-a', '2026-07-30T10:01:00Z'),
        ('${A1}', 'view',       'm-b', '2026-07-30T10:00:00Z'),
        ('${A1}', 'impression', 'm-b', '2026-07-30T10:05:00Z'),
        ('${A1}', 'view',       'm-c', '2026-07-30T11:00:00Z')
    `);

    const { current } = await newsSummary(db, staff, { range: earlier });

    expect(current).toMatchObject({
      impressions: 2,
      views: 3,
      matchedViews: 1,
      directOpens: 2,
      exposures: 2,
      clickedExposures: 1,
      ctr: 50,
    });
    await conn.unsafe("DELETE FROM news_analytics WHERE device_id LIKE 'm-%'");
  });

  describe("top articles ranking", () => {
    // A window of its own (see the matched-views test above).
    const window = resolveRange({
      days: 7,
      now: new Date("2026-07-31T10:00:00Z"),
    });
    const at = (day: number, device: string, event: string, article: string) =>
      `('${article}', '${event}', '${device}', '2026-07-${day}T10:00:00Z')`;

    const seed = async (rows: string[]) =>
      await conn.unsafe(
        `INSERT INTO news_analytics (article_id, event, device_id, timestamp) VALUES ${rows.join(",")}`
      );
    const clean = async () =>
      await conn.unsafe(
        "DELETE FROM news_analytics WHERE device_id LIKE 'r-%'"
      );

    it("ranks by distinct readers, not raw views, and by views when asked", async () => {
      // A1: three devices, one view each. A2: one device, five views.
      await seed([
        at(30, "r-1", "view", A1),
        at(30, "r-2", "view", A1),
        at(30, "r-3", "view", A1),
        ...[1, 2, 3, 4, 5].map((_, i) => at(25 + i, "r-4", "view", A2)),
      ]);

      const byReaders = await newsTopArticles(db, staff, { range: window });
      const byViews = await newsTopArticles(db, staff, {
        range: window,
        sortBy: "views",
      });
      await clean();

      expect(byReaders.map((t) => t.id)).toEqual([A1, A2]);
      expect(byReaders[0]).toMatchObject({ readers: 3, views: 3 });
      expect(byReaders[1]).toMatchObject({ readers: 1, views: 5 });
      expect(byViews.map((t) => t.id)).toEqual([A2, A1]);
    });

    it("orders equal articles by id so the list never shuffles", async () => {
      await seed([at(30, "r-1", "view", A2), at(30, "r-2", "view", A1)]);
      const [first, second] = await newsTopArticles(db, staff, {
        range: window,
      });
      await clean();

      expect([first?.id, second?.id]).toEqual([A1, A2]);
    });

    it("puts a late spike above an evenly spread article under rising, and drops articles with under 3 views", async () => {
      // A1: 6 views on the last two days. A2: 6 views spread across the week.
      // The third article would score highest but has only 2 views.
      await seed([
        ...[0, 1, 2, 3, 4, 5].map((i) =>
          at(i < 3 ? 30 : 31, `r-${i}`, "view", A1)
        ),
        ...[25, 26, 27, 28, 29, 30].map((day, i) =>
          at(day, `r-1${i}`, "view", A2)
        ),
        at(31, "r-20", "view", A3),
        at(31, "r-21", "view", A3),
      ]);

      const rising = await newsTopArticles(db, staff, {
        range: window,
        sortBy: "rising",
      });
      await clean();

      expect(rising.map((t) => t.id)).toEqual([A1, A2]);
      expect(rising[0]?.trend).toBeGreaterThan(rising[1]?.trend ?? 0);
    });

    it("returns an empty list for every sort when nothing happened", async () => {
      for (const sortBy of [
        "readers",
        "reads",
        "views",
        "impressions",
        "rising",
      ] as const) {
        expect(
          await newsTopArticles(db, staff, { range: window, sortBy })
        ).toEqual([]);
      }
    });
  });

  it("never reports click-through above 100%, however often a reader reopens an article", async () => {
    const earlier = resolveRange({
      days: 7,
      now: new Date("2026-07-31T10:00:00Z"),
    });
    await conn.unsafe(`
      INSERT INTO news_analytics (article_id, event, device_id, timestamp) VALUES
        ('${A1}', 'impression', 'c-a', '2026-07-30T10:00:00Z'),
        ('${A1}', 'view',       'c-a', '2026-07-30T10:01:00Z'),
        ('${A1}', 'view',       'c-a', '2026-07-30T11:00:00Z'),
        ('${A1}', 'view',       'c-a', '2026-07-30T12:00:00Z'),
        ('${A1}', 'view',       'c-a', '2026-07-30T13:00:00Z'),
        -- seen before the period began, opened inside it: not this period's click
        ('${A1}', 'impression', 'c-b', '2026-07-10T10:00:00Z'),
        ('${A1}', 'view',       'c-b', '2026-07-30T10:00:00Z')
    `);

    const { current } = await newsSummary(db, staff, { range: earlier });
    const [top] = await newsTopArticles(db, staff, { range: earlier });
    await conn.unsafe("DELETE FROM news_analytics WHERE device_id LIKE 'c-%'");

    expect(current).toMatchObject({
      impressions: 1,
      views: 5,
      matchedViews: 4,
      directOpens: 1,
      exposures: 1,
      clickedExposures: 1,
      ctr: 100,
    });
    expect(top).toMatchObject({ id: A1, ctr: 100 });
  });

  it("counts events sent without an event id", async () => {
    const earlier = resolveRange({
      days: 7,
      now: new Date("2026-07-31T10:00:00Z"),
    });
    await conn.unsafe(`
      INSERT INTO news_analytics (article_id, event, device_id, event_id, timestamp) VALUES
        ('${A1}', 'view', 'q-a', 'evt-12345678', '2026-07-30T10:00:00Z'),
        ('${A1}', 'view', 'q-b', NULL, '2026-07-30T10:01:00Z'),
        ('${A1}', 'view', 'q-c', NULL, '2026-07-30T10:02:00Z')
    `);

    const quality = await newsEventQuality(db, staff, { range: earlier });
    await conn.unsafe("DELETE FROM news_analytics WHERE device_id LIKE 'q-%'");

    expect(quality).toEqual({ events: 3, eventsWithoutId: 2 });
  });

  it("assembles an article's whole report", async () => {
    const report = await newsArticleReport(db, staff, A1, { range });

    expect(report.article?.title).toBe("Fuel price review");
    expect(report.summary.current.views).toBe(3);
    expect(report.daily).toHaveLength(7);
    expect(report.engagement.shareMethods[0]).toEqual({
      method: "whatsapp",
      shares: 2,
    });
  });

  describe("audience", () => {
    const audience = { range, now: NOW };

    it("counts the audience without naming anyone", async () => {
      const summary = await audienceSummary(db, staff, audience);

      expect(summary).toEqual({
        registered: 4,
        newUsers: { current: 2, previous: 1 },
        active7: 2,
        active30: 3,
        emailVerified: 2,
        emailVerifiedRate: 50,
        pushEnabled: 2,
        pushRate: 50,
        guests: 1,
      });
    });

    it("fills each day with new signups", async () => {
      const days = await audienceDaily(db, staff, audience);

      expect(days).toHaveLength(7);
      expect(days.find((d) => d.date === "2026-09-15")).toEqual({
        date: "2026-09-15",
        newUsers: 1,
      });
      expect(days.find((d) => d.date === "2026-09-19")).toEqual({
        date: "2026-09-19",
        newUsers: 1,
      });
      expect(days.find((d) => d.date === "2026-09-14")).toEqual({
        date: "2026-09-14",
        newUsers: 0,
      });
    });

    it("splits active tokens by device and version", async () => {
      const devices = await audienceDevices(db, staff, audience);

      expect(devices.byType).toEqual([
        { label: "ios", tokens: 2 },
        { label: "android", tokens: 1 },
        { label: "unknown", tokens: 1 },
      ]);
      expect(devices.byVersion).toEqual([
        { label: "2.4.6", tokens: 3 },
        { label: "2.4.5", tokens: 1 },
      ]);
    });

    it("prefers the checked country and groups the rest", async () => {
      const countries = await audienceCountries(db, staff, audience);

      expect(countries).toEqual([
        { country: "GH", users: 1 },
        { country: "NG", users: 1 },
        { country: "unknown", users: 1 },
        { country: "US", users: 1 },
      ]);
    });

    it("averages feedback over the period only", async () => {
      const feedback = await feedbackSummary(db, staff, audience);

      expect(feedback.total).toBe(3);
      expect(feedback.average).toBe(3);
      expect(feedback.byType).toEqual([
        { type: "general", count: 2, average: 4 },
        { type: "feature", count: 1, average: 1 },
      ]);
    });
  });

  describe("attention", () => {
    it("counts every queue without naming anyone", async () => {
      const counts = await needsAttention(db, staff, { now: NOW });

      expect(counts).toEqual({
        commentsHidden: 2,
        reportsPending: 1,
        identityInReview: 1,
        flagsUnreviewed: 2,
        pushFailed: 1,
        witnessWeek: 1,
        largeGrants: 0,
      });
    });

    it("counts only large point grants in the last 7 days", async () => {
      await conn.unsafe(`
        INSERT INTO activities (type, point, action, user_id, created_at) VALUES
          ('point', 6000, 'surveyTask', '${USER}', '2026-09-19T08:00:00Z'),
          ('point', 6000, 'surveyTask', '${USER}', '2026-09-10T08:00:00Z'),
          ('point', 5000, 'surveyTask', '${USER}', '2026-09-19T09:00:00Z')
      `);

      const counts = await needsAttention(db, staff, { now: NOW });

      await conn.unsafe(
        `DELETE FROM activities WHERE user_id = '${USER}' AND point >= 5000`
      );

      expect(counts.largeGrants).toBe(1);
    });

    it("rates the period's campaigns from their deliveries", async () => {
      const report = await pushReport(db, staff, { range });

      expect(report.campaigns.map((c) => c.title)).toEqual([
        "Morning brief",
        "Evening",
      ]);
      expect(report.campaigns[0]).toMatchObject({
        delivered: 2,
        opened: 1,
        failed: 1,
        total: 4,
        openedRate: 25,
      });
      expect(report.campaigns[1]).toMatchObject({
        title: "Evening",
        delivered: 3,
        opened: 0,
        total: 3,
        openedRate: 0,
      });
      // 5 delivered, 1 opened, 1 failed, out of 7 deliveries, over both campaigns.
      expect(report.totals).toEqual({
        campaigns: 2,
        delivered: 5,
        opened: 1,
        failed: 1,
        openedRate: 14.3,
        failedRate: 14.3,
      });
    });

    it("totals every campaign even when only some are listed", async () => {
      // Only the newest is listed; the totals still cover both.
      const report = await pushReport(db, staff, { range, limit: 1 });

      expect(report.campaigns.map((c) => c.title)).toEqual(["Morning brief"]);
      expect(report.totals).toMatchObject({
        campaigns: 2,
        delivered: 5,
        opened: 1,
        failed: 1,
      });
    });
  });

  describe("giveaway", () => {
    const G1 = "e1000000-0000-4000-8000-000000000001";

    it("reports a live giveaway's whole story", async () => {
      const report = await giveawayReport(db, staff, G1, {
        range,
        now: NOW,
      });

      expect(report.state).toMatchObject({
        name: "Weekly draw",
        status: "active",
        live: true,
        msToDraw: 684_000_000,
        totalValidParticipants: 40,
        drawCompletedAt: null,
      });
      expect(report.tickets).toEqual({ issued: 10, entrants: 2 });
      expect(report.ticketDaily.find((d) => d.date === "2026-09-15")).toEqual({
        date: "2026-09-15",
        issued: 5,
        entrants: 1,
      });
      expect(report.ticketDaily.find((d) => d.date === "2026-09-19")).toEqual({
        date: "2026-09-19",
        issued: 2,
        entrants: 1,
      });
      expect(report.engagements.totals).toEqual({
        partner: 2,
        google: 1,
        boost: 2,
        featuredOffer: 1,
      });
      expect(
        report.engagements.days.find((d) => d.date === "2026-09-16")
      ).toEqual({ date: "2026-09-16", partner: 1, google: 0 });
      expect(report.pool).toEqual([
        {
          tier: "tier1",
          candidates: 30,
          lockedAt: "2026-09-19T08:00:00.000Z",
        },
        {
          tier: "tier2",
          candidates: 12,
          lockedAt: "2026-09-19T08:00:00.000Z",
        },
      ]);
      expect(report.prizes).toEqual([
        { tier: "tier1", maxUnits: 5, awarded: 2, remaining: 3 },
        { tier: "tier2", maxUnits: 10, awarded: 0, remaining: 10 },
      ]);
      expect(report.winners.total).toBe(4);
      expect(report.winners.byTier).toEqual([
        { tier: "tier1", winners: 2 },
        { tier: "tier2", winners: 2 },
      ]);
      expect(report.recentWinners.map((w) => w.prize)).toEqual([
        "Airtime 1GB",
        "Airtime 2GB",
        "Headphones",
        "Headphones",
      ]);
      expect(report.fulfilment).toEqual({
        sent: 2,
        alreadySent: 1,
        retryableFailures: 1,
        permanentFailures: 0,
        skipped: 2,
      });
      expect(report.attention).toEqual({
        onHold: 1,
        awaitingVerification: 0,
        // One disqualified winner, who has two fulfilment attempts: counted once.
        disqualified: 1,
        fulfilmentFailing: 1,
      });
      expect(JSON.stringify(report)).not.toContain(USER);
    });

    it("does not call a giveaway live before its start date", async () => {
      // Switched on (active) but opening on the 22nd; asked on the 20th.
      const report = await giveawayReport(
        db,
        staff,
        "e1000000-0000-4000-8000-000000000009",
        { range, now: NOW }
      );

      expect(report.state).toMatchObject({
        name: "Scheduled",
        phase: "pending",
        live: false,
        msToDraw: null,
        msToOpen: 165_600_000,
      });
    });
  });

  describe("partners", () => {
    it("shows a partner only their own numbers", async () => {
      const { conversions, shop } = await partnerSummary(db, partner1, {
        range,
      });

      expect(conversions.current).toEqual({
        clicks: 4,
        waiting: 1,
        pending: 1,
        awarded: 1,
        failed: 1,
        conversions: 2,
        pointsAwarded: 250,
        conversionRate: 50,
      });
      expect(conversions.previous.clicks).toBe(1);
      expect(shop.current).toEqual({
        views: 4,
        clicks: 2,
        uniqueViews: 2,
        uniqueClicks: 1,
      });
    });

    it("shows staff every partner together, or one on request", async () => {
      const all = await partnerSummary(db, staff, { range });
      const two = await partnerSummary(db, staff, { range, partnerId: P2 });

      expect(all.conversions.current.clicks).toBe(5);
      expect(two.conversions.current).toMatchObject({
        clicks: 1,
        awarded: 1,
        pointsAwarded: 400,
      });
    });

    it("counts clicks and conversions on their own days", async () => {
      const days = await partnerDaily(db, partner1, { range });

      expect(days).toHaveLength(7);
      expect(days.find((d) => d.date === "2026-09-19")).toEqual({
        date: "2026-09-19",
        clicks: 2,
        conversions: 1,
      });
      expect(days.find((d) => d.date === "2026-09-20")).toEqual({
        date: "2026-09-20",
        clicks: 1,
        conversions: 1,
      });
    });

    it("lists a partner's own conversions, newest first, with no reader in them", async () => {
      const rows = await partnerRecentConversions(db, partner1, {});

      // By the latest thing that happened to each: clk-3 was clicked at 08:00
      // on the 20th, clk-2 converted at 07:00 that day, and so on back.
      expect(rows.map((r) => r.clickId)).toEqual([
        "clk-3",
        "clk-2",
        "clk-1",
        "clk-4",
        "clk-6",
      ]);
      expect(rows.every((r) => r.partnerName === "Shopwise")).toBe(true);
      expect(rows.find((r) => r.clickId === "clk-1")).toMatchObject({
        status: "awarded",
        pointsAwarded: 250,
        partnerOrderId: "ORD-1",
        content: "Weekend offer",
      });
      expect(JSON.stringify(rows)).not.toContain(USER);
    });

    it("tells a partner how their postbacks are being received", async () => {
      const health = await partnerPostbackHealth(db, partner1, { range });

      // 7 in the period: 2 accepted, 1 reported failed, 1 repeat, 3 rejected.
      // The August one is outside it; the other partner's two are not theirs.
      expect(health).toEqual({
        total: 7,
        accepted: 2,
        failedReported: 1,
        duplicate: 1,
        rejected: 3,
        rejectedRate: 42.9,
        lastReceivedAt: "2026-09-20T08:00:00.000Z",
        rejectedReasons: [
          { reason: "signature does not match", count: 2 },
          { reason: "missing signature", count: 1 },
        ],
      });
    });

    it("shows staff every partner's postbacks together, or one on request", async () => {
      const all = await partnerPostbackHealth(db, staff, { range });
      const two = await partnerPostbackHealth(db, staff, {
        range,
        partnerId: P2,
      });

      expect(all).toMatchObject({ total: 9, accepted: 3, rejected: 4 });
      expect(all.rejectedReasons.map((r) => r.reason)).toEqual([
        "signature does not match",
        "missing signature",
        "partner has no webhook secret",
      ]);
      expect(two).toMatchObject({ total: 2, accepted: 1, rejected: 1 });
    });

    it("still reports the latest postback when the period is quiet", async () => {
      // A window with nothing in it, but the partner did post back before.
      const quiet = resolveRange({
        days: 7,
        now: new Date("2026-12-01T10:00:00Z"),
      });

      const health = await partnerPostbackHealth(db, partner1, {
        range: quiet,
      });

      expect(health.total).toBe(0);
      expect(health.rejectedRate).toBeNull();
      expect(health.lastReceivedAt).toBe("2026-09-20T08:00:00.000Z");
    });
  });
  describe("discover", () => {
    const evt = (
      event: string,
      device: string,
      at: string,
      extra: {
        section?: string;
        type?: string;
        item?: string;
        source?: string;
      } = {}
    ) =>
      `('${event}', ${extra.section ? `'${extra.section}'` : "NULL"}, ${extra.type ? `'${extra.type}'` : "NULL"}, ${extra.item ? `'${extra.item}'` : "NULL"}, ${extra.source ? `'${extra.source}'` : "NULL"}, 's-${device}', '${device}', '${at}')`;

    beforeAll(async () => {
      await conn.unsafe(`
        CREATE TYPE enum_discover_events_event AS ENUM('view','section','open','game_launch','game_blocked','game_report');
        CREATE TABLE discover_events (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          event enum_discover_events_event NOT NULL,
          section varchar, item_type varchar, item_id varchar, source varchar,
          user_id varchar, session_id varchar NOT NULL, device_id varchar NOT NULL,
          platform varchar, event_id varchar, dedupe_key varchar UNIQUE,
          timestamp timestamptz NOT NULL, received_at timestamptz);
        INSERT INTO discover_events (event, section, item_type, item_id, source, session_id, device_id, timestamp) VALUES
          ${[
            // This period (14-20 September): three devices open Discover.
            evt("view", "d1", "2026-09-19T09:00:00Z", { section: "all" }),
            evt("view", "d1", "2026-09-19T09:30:00Z", { section: "all" }),
            evt("view", "d2", "2026-09-19T10:00:00Z", { section: "games" }),
            evt("view", "d3", "2026-09-20T08:00:00Z", { section: "all" }),
            evt("section", "d1", "2026-09-19T09:01:00Z", { section: "games" }),
            evt("section", "d2", "2026-09-19T10:01:00Z", {
              section: "surveys",
            }),
            evt("open", "d1", "2026-09-19T09:02:00Z", {
              type: "game",
              item: "prism-match-3d",
              section: "games",
            }),
            evt("open", "d2", "2026-09-19T10:02:00Z", {
              type: "game",
              item: "2048",
              section: "games",
            }),
            evt("open", "d2", "2026-09-19T10:03:00Z", { type: "brands" }),
            evt("game_launch", "d1", "2026-09-19T09:03:00Z", {
              type: "game",
              item: "prism-match-3d",
            }),
            evt("game_launch", "d1", "2026-09-19T09:40:00Z", {
              type: "game",
              item: "prism-match-3d",
            }),
            evt("game_launch", "d2", "2026-09-19T10:04:00Z", {
              type: "game",
              item: "2048",
            }),
            evt("game_blocked", "d3", "2026-09-20T08:01:00Z", {
              type: "game",
              item: "2048",
              source: "age",
            }),
            evt("game_report", "d2", "2026-09-19T10:30:00Z", { item: "2048" }),
            // The period before (7-13 September): two devices.
            evt("view", "d1", "2026-09-10T09:00:00Z", { section: "all" }),
            evt("view", "d4", "2026-09-11T09:00:00Z", { section: "all" }),
            // Outside both windows.
            evt("view", "d9", "2026-08-01T09:00:00Z", { section: "all" }),
          ].join(",\n")};
      `);
    });

    it("counts devices that opened Discover, now and before", async () => {
      const summary = await discoverSummary(db, staff, { range });
      expect(summary.openers).toEqual({ current: 3, previous: 2 });
      expect(summary).toMatchObject({
        itemOpens: 3,
        gameLaunches: 3,
        gamesBlocked: 1,
        gameReports: 1,
      });
      expect(summary.reach).toBe(
        summary.readers === 0
          ? null
          : Math.round((3 / summary.readers) * 1000) / 10
      );
    });

    it("lists every section, counting a view and a switch as showing it", async () => {
      const sections = await discoverSections(db, staff, { range });
      expect(sections.map((s) => s.section)).toEqual([
        "all",
        "apps",
        "games",
        "books",
        "surveys",
        "events",
      ]);
      // all: d1 twice + d3; games: d2 view + d1 switch; surveys: d2 switch.
      expect(sections.find((s) => s.section === "all")).toEqual({
        section: "all",
        views: 3,
        people: 2,
      });
      expect(sections.find((s) => s.section === "games")).toEqual({
        section: "games",
        views: 2,
        people: 2,
      });
      expect(sections.find((s) => s.section === "surveys")).toEqual({
        section: "surveys",
        views: 1,
        people: 1,
      });
      expect(sections.find((s) => s.section === "apps")).toEqual({
        section: "apps",
        views: 0,
        people: 0,
      });
    });

    it("counts what was opened, by kind and by person", async () => {
      const items = await discoverItems(db, staff, { range });
      expect(items.find((i) => i.type === "game")).toEqual({
        type: "game",
        opens: 2,
        people: 2,
      });
      expect(items.find((i) => i.type === "brands")).toEqual({
        type: "brands",
        opens: 1,
        people: 1,
      });
      expect(items.find((i) => i.type === "app")).toEqual({
        type: "app",
        opens: 0,
        people: 0,
      });
    });

    it("ranks games by launches", async () => {
      const games = await discoverGames(db, staff, { range });
      expect(games).toEqual([
        { game: "prism-match-3d", launches: 2, players: 1 },
        { game: "2048", launches: 1, players: 1 },
      ]);
    });

    it("gives one bar per day with empty days at zero", async () => {
      const days = await discoverDaily(db, staff, { range });
      expect(days).toHaveLength(7);
      expect(days.find((d) => d.date === "2026-09-19")?.openers).toBe(2);
      expect(days.find((d) => d.date === "2026-09-20")?.openers).toBe(1);
      expect(days.find((d) => d.date === "2026-09-15")?.openers).toBe(0);
    });
  });

  describe("points", () => {
    const P1 = "91000000-0000-4000-8000-000000000001";
    const P2 = "91000000-0000-4000-8000-000000000002";
    const P3 = "91000000-0000-4000-8000-000000000003";
    const P4 = "91000000-0000-4000-8000-000000000004";
    const P5 = "91000000-0000-4000-8000-000000000005";

    beforeAll(async () => {
      await conn.unsafe(`
        INSERT INTO users (id, created_at) VALUES
          ('${P1}', '2026-01-01T08:00:00Z'),
          ('${P2}', '2026-02-01T08:00:00Z'),
          ('${P3}', '2026-03-01T08:00:00Z'),
          ('${P4}', '2026-04-01T08:00:00Z'),
          ('${P5}', '2026-05-01T08:00:00Z');
        INSERT INTO activities (type, point, action, user_id, metadata, created_at) VALUES
          ('point', 500, 'signUp', '${P1}', NULL, '2026-09-14T08:00:00Z'),
          ('point', 10, 'read', '${P1}', NULL, '2026-09-19T09:00:00Z'),
          ('point', -250, 'ticketPurchase', '${P1}', NULL, '2026-09-19T10:00:00Z'),
          ('point', -50, 'pointReversal', '${P1}', NULL, '2026-09-20T08:00:00Z'),
          ('point', 3000, 'lottery', '${P2}', NULL, '2026-09-15T08:00:00Z'),
          ('point', 6000, 'surveyTask', '${P3}', NULL, '2026-09-16T08:00:00Z'),
          ('point', 400, 'surveyTask', '${P4}', '{"provider":"cpx"}', '2026-09-17T08:00:00Z'),
          ('point', 300, 'surveyTask', '${P5}', '{"provider":"rapido"}', '2026-09-18T08:00:00Z'),
          ('point', 200, 'surveyTask', '${P5}', NULL, '2026-09-18T09:00:00Z'),
          ('point', 100, 'surveyTask', '${P5}', '"garbage"'::jsonb, '2026-09-20T09:00:00Z'),
          ('badge', 1000, 'read', '${P1}', NULL, '2026-09-19T11:00:00Z'),
          ('reward', 1000, 'read', '${P1}', NULL, '2026-09-19T12:00:00Z'),
          ('point', 9999, 'read', '${P1}', NULL, '2026-08-01T08:00:00Z');
      `);
    });

    it("totals issued, spent, reversed, net, earners and outstanding", async () => {
      const summary = await pointsSummary(db, staff, { range });

      expect(summary.current).toEqual({
        issued: 10_510,
        spent: 250,
        reversed: 50,
        net: 10_210,
        activeEarners: 5,
        largeGrants: 1,
      });
      // 10,510 issued, 250 spent, 50 reversed, plus 9,999 from August: all time.
      expect(summary.outstanding).toBe(20_209);
    });

    it("splits sources, with legacy survey rows and malformed metadata as form", async () => {
      const sources = await pointsBySource(db, staff, { range });

      expect(sources).toEqual([
        { source: "form", issued: 6300, spent: 0, users: 2 },
        { source: "lottery", issued: 3000, spent: 0, users: 1 },
        { source: "signUp", issued: 500, spent: 0, users: 1 },
        { source: "cpx", issued: 400, spent: 0, users: 1 },
        { source: "rapido", issued: 300, spent: 0, users: 1 },
        { source: "read", issued: 10, spent: 0, users: 1 },
        { source: "pointReversal", issued: 0, spent: 0, users: 1 },
        { source: "ticketPurchase", issued: 0, spent: 250, users: 1 },
      ]);
    });

    it("gives one point row per day, with reversals kept out of spent", async () => {
      const days = await pointsDaily(db, staff, { range });

      expect(days).toHaveLength(7);
      expect(days.map((d) => d.date)).toEqual([
        "2026-09-14",
        "2026-09-15",
        "2026-09-16",
        "2026-09-17",
        "2026-09-18",
        "2026-09-19",
        "2026-09-20",
      ]);
      expect(days.find((d) => d.date === "2026-09-18")).toEqual({
        date: "2026-09-18",
        issued: 500,
        spent: 0,
      });
      expect(days.find((d) => d.date === "2026-09-19")).toEqual({
        date: "2026-09-19",
        issued: 10,
        spent: 250,
      });
      expect(days.find((d) => d.date === "2026-09-20")).toEqual({
        date: "2026-09-20",
        issued: 100,
        spent: 0,
      });
      expect(days.find((d) => d.date === "2026-09-17")?.issued).toBe(400);
    });

    it("returns a zero-filled week for an empty period without error", async () => {
      const empty = resolveRange({
        days: 7,
        now: new Date("2026-12-01T10:00:00Z"),
      });

      const summary = await pointsSummary(db, staff, { range: empty });
      const days = await pointsDaily(db, staff, { range: empty });
      const sources = await pointsBySource(db, staff, { range: empty });

      expect(summary.current).toEqual({
        issued: 0,
        spent: 0,
        reversed: 0,
        net: 0,
        activeEarners: 0,
        largeGrants: 0,
      });
      expect(summary.outstanding).toBe(20_209);
      expect(days).toHaveLength(7);
      expect(days.every((d) => d.issued === 0 && d.spent === 0)).toBe(true);
      expect(sources).toEqual([]);
    });

    it("reports a reversal-only period as negative net with no spend or earners", async () => {
      const window = resolveRange({
        days: 7,
        now: new Date("2026-06-30T10:00:00Z"),
      });
      await conn.unsafe(`
        INSERT INTO activities (type, point, action, user_id, created_at)
        VALUES ('point', -50, 'pointReversal', '${P1}', '2026-06-29T08:00:00Z')
      `);

      const summary = await pointsSummary(db, staff, { range: window });
      const days = await pointsDaily(db, staff, { range: window });

      await conn.unsafe(
        "DELETE FROM activities WHERE created_at = '2026-06-29T08:00:00Z'"
      );

      expect(summary.current).toEqual({
        issued: 0,
        spent: 0,
        reversed: 50,
        net: -50,
        activeEarners: 0,
        largeGrants: 0,
      });
      expect(days.every((d) => d.issued === 0 && d.spent === 0)).toBe(true);
    });
  });

  describe("partner integration mix", () => {
    it("counts partners when the enum has no postback value, as in production", async () => {
      // Comparing the enum column to the literal 'postback' used to raise
      // `invalid input value for enum` and took the admin home page down.
      const rows = await partnerIntegrationSummary(db, staff);

      expect(rows.map((r) => [r.method, r.partners])).toEqual([
        ["manual", 1],
        ["webhook", 1],
      ]);
    });

    it("folds a legacy postback partner into webhook where the enum has it", async () => {
      await conn.unsafe(
        `ALTER TYPE enum_partners_integration_method ADD VALUE 'postback'`
      );
      await conn.unsafe(
        `UPDATE partners SET integration_method = 'postback' WHERE company_name = 'FreshCart'`
      );

      const rows = await partnerIntegrationSummary(db, staff);

      expect(rows.map((r) => [r.method, r.partners])).toEqual([["webhook", 2]]);
    });
  });

  describe("points economy ranking", () => {
    const Q1 = "92000000-0000-4000-8000-000000000001";
    const Q2 = "92000000-0000-4000-8000-000000000002";
    const Q3 = "92000000-0000-4000-8000-000000000003";
    const Q4 = "92000000-0000-4000-8000-000000000004";
    const Q5 = "92000000-0000-4000-8000-000000000005";
    const Q6 = "92000000-0000-4000-8000-000000000006";
    const Q7 = "92000000-0000-4000-8000-000000000007";
    const Q8 = "92000000-0000-4000-8000-000000000008";
    const Q9 = "92000000-0000-4000-8000-000000000009";
    const Q10 = "92000000-0000-4000-8000-000000000010";
    const ranking = resolveRange({
      days: 7,
      now: new Date("2026-07-31T10:00:00Z"),
    });

    beforeAll(async () => {
      await conn.unsafe("DELETE FROM activities");
      await conn.unsafe(`
        INSERT INTO users (id, created_at, name, username) VALUES
          ('${Q1}', '2026-01-01T08:00:00Z', NULL, NULL),
          ('${Q2}', '2026-01-02T08:00:00Z', NULL, NULL),
          ('${Q3}', '2026-01-03T08:00:00Z', 'Ada Obi', 'ada'),
          ('${Q4}', '2026-01-04T08:00:00Z', NULL, NULL),
          ('${Q5}', '2026-01-05T08:00:00Z', NULL, NULL),
          ('${Q6}', '2026-01-06T08:00:00Z', NULL, NULL),
          ('${Q7}', '2026-01-07T08:00:00Z', NULL, NULL),
          ('${Q8}', '2026-01-08T08:00:00Z', 'Bayo Ade', 'bayo'),
          ('${Q9}', '2026-01-09T08:00:00Z', NULL, NULL),
          ('${Q10}', '2026-01-10T08:00:00Z', NULL, NULL);
        INSERT INTO activities (type, point, action, user_id, metadata, created_at) VALUES
          ('point', 500, 'signUp', '${Q1}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 5001, 'surveyTask', '${Q2}', NULL, '2026-07-27T08:00:00Z'),
          ('point', 200, 'read', '${Q2}', NULL, '2026-07-28T08:00:00Z'),
          ('point', 5000, 'read', '${Q3}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 300, 'read', '${Q4}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 300, 'read', '${Q5}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 400, 'surveyTask', '${Q6}', '{"provider":"cpx"}', '2026-07-25T08:00:00Z'),
          ('point', 100, 'read', '${Q6}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 4200, 'lottery', '${Q7}', NULL, '2026-07-25T08:00:00Z'),
          ('point', 300, 'read', '${Q7}', NULL, '2026-07-26T08:00:00Z'),
          ('point', 9000, 'lottery', '${Q8}', NULL, '2026-07-30T08:00:00Z'),
          ('point', -100, 'ticketPurchase', '${Q9}', NULL, '2026-07-29T08:00:00Z'),
          ('point', -50, 'pointReversal', '${Q10}', NULL, '2026-07-29T08:00:00Z');
      `);
    });

    it("ranks by earned in the period, never by balance", async () => {
      const rows = await pointsLeaderboard(db, staff, { range: ranking });

      expect(rows.map((r) => [r.rank, r.userId, r.earned, r.balance])).toEqual([
        [1, Q3, 5000, 5000],
        [2, Q7, 4500, 4500],
        [3, Q6, 500, 500],
        [4, Q4, 300, 300],
        [5, Q5, 300, 300],
        [6, Q2, 200, 5201],
      ]);
      expect(rows[5]?.topSource).toBe("read");
      expect(rows[2]?.topSource).toBe("cpx");
      expect(rows[1]?.topSource).toBe("lottery");
      expect(rows[0]?.joinedAt).toBe("2026-01-03T08:00:00.000Z");
      expect(rows[0]).toMatchObject({
        name: "Ada Obi",
        username: "ada",
        events: 1,
        peakHour: 5000,
      });
      expect(rows[1]).toMatchObject({ name: null, events: 2, peakHour: 4200 });
      expect(JSON.stringify(rows)).not.toContain("@");
    });

    it("leaves out a user whose only activity is the sign-up bonus", async () => {
      const rows = await pointsLeaderboard(db, staff, { range: ranking });

      expect(rows.some((r) => r.userId === Q1)).toBe(false);
    });

    it("excludes a grant above 5,000 from earned but not from balance", async () => {
      const rows = await pointsLeaderboard(db, staff, { range: ranking });

      expect(rows.find((r) => r.userId === Q2)).toMatchObject({
        earned: 200,
        balance: 5201,
      });
    });

    it("does not exclude a grant of exactly 5,000 and does not flag it", async () => {
      const rows = await pointsLeaderboard(db, staff, { range: ranking });
      const grants = await pointsLargeGrants(db, staff, { range: ranking });

      expect(rows.find((r) => r.userId === Q3)?.earned).toBe(5000);
      expect(grants.some((g) => g.userId === Q3)).toBe(false);
      expect(grants.map((g) => g.points)).toEqual([9000, 5001]);
    });

    it("does not rank activity that belongs to no user", async () => {
      await conn.unsafe(`
        INSERT INTO activities (type, point, action, user_id, created_at)
        VALUES ('point', 4000, 'share', NULL, '2026-07-26T09:00:00Z')
      `);

      const rows = await pointsLeaderboard(db, staff, { range: ranking });
      await conn.unsafe("DELETE FROM activities WHERE user_id IS NULL");

      expect(rows.every((row) => row.userId !== null)).toBe(true);
      expect(rows.map((row) => row.rank)).toEqual(
        rows.map((_, index) => index + 1)
      );
    });

    it("orders equal earned by user id", async () => {
      const rows = await pointsLeaderboard(db, staff, { range: ranking });
      const tied = rows.filter((r) => r.earned === 300);

      expect(tied.map((r) => r.userId)).toEqual([Q4, Q5]);
    });

    it("lists large grants newest first, with the legacy survey source", async () => {
      const grants = await pointsLargeGrants(db, staff, { range: ranking });

      expect(grants.map((g) => g.userId)).toEqual([Q8, Q2]);
      expect(grants[1]).toMatchObject({
        action: "surveyTask",
        source: "form",
        points: 5001,
        at: "2026-07-27T08:00:00.000Z",
      });
      expect(grants[0]).toMatchObject({
        action: "lottery",
        source: "lottery",
        name: "Bayo Ade",
        username: "bayo",
      });
      expect(grants[1]).toMatchObject({ name: null, username: null });
    });

    it("counts large grants in the summary", async () => {
      const summary = await pointsSummary(db, staff, { range: ranking });

      expect(summary.current.largeGrants).toBe(2);
    });

    it("clamps a leaderboard limit and keeps ranks contiguous", async () => {
      const all = await pointsLeaderboard(db, staff, { range: ranking });
      const two = await pointsLeaderboard(db, staff, {
        range: ranking,
        limit: 2,
      });

      expect(all.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(two.map((r) => r.rank)).toEqual([1, 2]);
      expect(
        await pointsLargeGrants(db, staff, { range: ranking, limit: 1 })
      ).toHaveLength(1);
    });

    it("gives median, p90 and the top-ten share over known balances", async () => {
      await conn.unsafe("DELETE FROM activities");
      await conn.unsafe(`
        INSERT INTO activities (type, point, action, user_id, created_at)
        SELECT 'point', n, 'read',
               ('93000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
               '2026-01-01T08:00:00Z'
        FROM generate_series(1, 12) AS n
      `);

      const concentration = await pointsConcentration(db, staff);

      expect(concentration.holders).toBe(12);
      expect(concentration.median).toBe(6.5);
      expect(concentration.p90).toBeCloseTo(10.9);
      // The largest ten hold 75 of the 78 points.
      expect(concentration.top10Share).toBe(96.2);
    });

    it("does not throw for a one-holder ledger", async () => {
      await conn.unsafe("DELETE FROM activities");
      await conn.unsafe(`
        INSERT INTO activities (type, point, action, user_id, created_at)
        VALUES ('point', 500, 'read', '${Q1}', '2026-01-01T08:00:00Z')
      `);

      const concentration = await pointsConcentration(db, staff);

      expect(concentration).toEqual({
        holders: 1,
        median: 500,
        p90: 500,
        top10Share: 100,
      });
    });

    it("gives zero holders and null shares for an empty ledger", async () => {
      await conn.unsafe("DELETE FROM activities");

      const concentration = await pointsConcentration(db, staff);

      expect(concentration).toEqual({
        holders: 0,
        median: null,
        p90: null,
        top10Share: null,
      });
    });
  });

  describe("retention activation", () => {
    const U1 = "93000000-0000-4000-8000-000000000001";
    const U2 = "93000000-0000-4000-8000-000000000002";
    const U3 = "93000000-0000-4000-8000-000000000003";
    const U4 = "93000000-0000-4000-8000-000000000004";
    const U5 = "93000000-0000-4000-8000-000000000005";
    const U6 = "93000000-0000-4000-8000-000000000006";
    const U7 = "93000000-0000-4000-8000-000000000007";
    const U8 = "93000000-0000-4000-8000-000000000008";
    const ACTIVE = resolveRange({
      days: 30,
      now: NOW,
      timeZone: "Africa/Lagos",
    });
    const filter = { range: ACTIVE, now: NOW };

    beforeAll(async () => {
      await conn.unsafe("DELETE FROM news_analytics");
      await conn.unsafe("DELETE FROM users");
      await conn.unsafe(`
        INSERT INTO users (id, is_anonymous, created_at) VALUES
          ('${U1}', FALSE, '2026-09-08T09:00:00Z'),
          ('${U2}', FALSE, '2026-09-08T10:00:00Z'),
          ('${U3}', FALSE, '2026-09-08T11:00:00Z'),
          ('${U4}', FALSE, '2026-09-08T12:00:00Z'),
          ('${U5}', TRUE,  '2026-09-15T08:00:00Z'),
          ('${U6}', FALSE, '2026-09-15T09:00:00Z'),
          ('${U7}', FALSE, '2026-09-19T23:30:00Z'),
          ('${U8}', FALSE, '2026-09-13T23:30:00Z'),
          -- Its only event is exactly 24 hours after signup; it must count.
          ('93000000-0000-4000-8000-000000000009', FALSE, '2026-09-08T13:00:00Z');
        INSERT INTO news_analytics (article_id, event, user_id, device_id, timestamp) VALUES
          ('${A1}', 'view', '${U1}', 'r-1', '2026-09-08T09:00:00Z'),
          ('${A1}', 'read', '${U1}', 'r-1', '2026-09-09T09:00:00Z'),
          ('${A1}', 'view', '${U2}', 'r-2', '2026-09-09T11:00:00Z'),
          ('${A1}', 'view', '${U3}', 'r-3', '2026-09-08T10:30:00Z'),
          ('${A1}', 'read', '${U4}', 'r-4', '2026-09-15T12:00:00Z'),
          ('${A1}', 'like', '${U6}', 'r-6', '2026-09-15T10:00:00Z'),
          ('${A1}', 'view', '99999999-9999-4999-8999-999999999999', 'r-x', '2026-09-09T10:00:00Z'),
          ('${A1}', 'view', NULL, 'r-n', '2026-09-09T10:00:00Z'),
          ('${A1}', 'view', '93000000-0000-4000-8000-000000000009', 'r-9', '2026-09-09T13:00:00Z');
      `);
    });

    it("counts each signup week, its mature accounts and who read", async () => {
      expect(await activationByWeek(db, staff, filter)).toEqual([
        {
          week: "2026-09-07",
          signups: 5,
          mature24h: 5,
          activated24h: 2,
          mature7d: 5,
          activated7d: 4,
          neverRead: 1,
        },
        {
          week: "2026-09-14",
          signups: 3,
          mature24h: 2,
          activated24h: 0,
          mature7d: 0,
          activated7d: 0,
          neverRead: 0,
        },
      ]);
    });

    it("counts a signup inside the last 24 hours but not in the 24-hour rate", async () => {
      const [week] = (await activationByWeek(db, staff, filter)).slice(-1);

      expect(week).toMatchObject({ signups: 3, mature24h: 2, activated24h: 0 });
    });

    it("puts a late Sunday UTC signup in the next Lagos week", async () => {
      const weeks = await activationByWeek(db, staff, filter);

      expect(weeks.map((w) => w.week)).toEqual(["2026-09-07", "2026-09-14"]);
    });

    it("returns nothing for a period with no signups", async () => {
      const earlier = resolveRange({
        days: 7,
        now: new Date("2025-01-10T10:00:00Z"),
        timeZone: "Africa/Lagos",
      });

      expect(
        await activationByWeek(db, staff, { range: earlier, now: NOW })
      ).toEqual([]);
    });

    it("returns nothing for an empty users table", async () => {
      await conn.unsafe("DELETE FROM users");

      expect(await activationByWeek(db, staff, filter)).toEqual([]);
    });
  });

  describe("retention device cohorts and activity", () => {
    const cohortRange = resolveRange({
      days: 90,
      now: NOW,
      timeZone: "Africa/Lagos",
    });
    const dailyRange = resolveRange({
      days: 7,
      now: NOW,
      timeZone: "Africa/Lagos",
    });
    const summaryRange = resolveRange({
      days: 30,
      now: NOW,
      timeZone: "Africa/Lagos",
    });

    beforeAll(async () => {
      await conn.unsafe("DELETE FROM news_analytics");
      await conn.unsafe(`
        INSERT INTO news_analytics (article_id, event, user_id, device_id, timestamp) VALUES
          ('${A1}', 'view', NULL, 'rt-a', '2026-08-17T09:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-a', '2026-08-18T09:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-a', '2026-08-20T09:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-a', '2026-08-27T09:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-a', '2026-09-09T09:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-b', '2026-08-17T10:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-b', '2026-08-23T10:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-c', '2026-08-17T11:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-c', '2026-08-27T11:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-d', '2026-08-17T12:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-d', '2026-09-09T12:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-e', '2026-08-17T13:00:00Z'),
          ('${A1}', 'view', NULL, 'rt-f', '2026-09-14T09:00:00Z'),
          -- 23:30 UTC on the 8th is 00:30 on the 9th in Lagos; the next
          -- evening is the day after it, so this is D1 and not D2.
          ('${A1}', 'view', NULL, 'rt-g', '2026-09-08T23:30:00Z'),
          ('${A1}', 'view', NULL, 'rt-g', '2026-09-09T23:30:00Z'),
          -- Late Sunday UTC is Monday in Lagos.
          ('${A1}', 'view', NULL, 'rt-h', '2026-09-13T23:30:00Z'),
          ('${A1}', 'view', NULL, 'dev-x', '2026-09-19T10:00:00Z'),
          ('${A1}', 'read', NULL, 'dev-x', '2026-09-19T11:00:00Z'),
          ('${A1}', 'view', NULL, 'dev-y', '2026-09-20T08:00:00Z'),
          -- 21 Sep in Lagos, after the period ends.
          ('${A1}', 'view', NULL, 'dev-z', '2026-09-20T23:30:00Z');
      `);
    });

    it("groups devices by the Lagos week of their first event", async () => {
      expect(
        await retentionCohorts(db, staff, { range: cohortRange, now: NOW })
      ).toEqual([
        {
          week: "2026-08-17",
          devices: 5,
          d1: { returned: 1, eligible: 5 },
          w1: { returned: 2, eligible: 5 },
          w2: { returned: 2, eligible: 5 },
          w4: { returned: 2, eligible: 5 },
        },
        {
          week: "2026-09-07",
          devices: 1,
          d1: { returned: 1, eligible: 1 },
          w1: { returned: 1, eligible: 1 },
          w2: { returned: 0, eligible: 0 },
          w4: { returned: 0, eligible: 0 },
        },
        {
          week: "2026-09-14",
          devices: 4,
          d1: { returned: 0, eligible: 2 },
          w1: { returned: 0, eligible: 0 },
          w2: { returned: 0, eligible: 0 },
          w4: { returned: 0, eligible: 0 },
        },
      ]);
    });

    it("counts each device once a day and leaves out after-midnight Lagos events", async () => {
      const days = await activeDevicesDaily(db, staff, {
        range: dailyRange,
        now: NOW,
      });

      expect(days.at(-1)).toEqual({ date: "2026-09-20", devices: 1 });
      expect(days.find((d) => d.date === "2026-09-19")).toEqual({
        date: "2026-09-19",
        devices: 1,
      });
      expect(days.filter((d) => d.devices === 0)).toHaveLength(4);
    });

    it("measures WAU, MAU and stickiness at each window's last day", async () => {
      expect(
        await activeDevicesSummary(db, staff, { range: summaryRange, now: NOW })
      ).toEqual({
        current: { wau: 4, mau: 9, avgDau30: 0.4, stickiness: 4.1 },
        previous: { wau: 5, mau: 5, avgDau30: 0.2, stickiness: 4.7 },
      });
    });

    it("returns empty results for an empty event table", async () => {
      await conn.unsafe("DELETE FROM news_analytics");

      expect(
        await retentionCohorts(db, staff, { range: cohortRange, now: NOW })
      ).toEqual([]);
      expect(
        await activeDevicesDaily(db, staff, { range: dailyRange, now: NOW })
      ).toEqual(
        Array.from({ length: 7 }, (_, i) => ({
          date: `2026-09-${String(14 + i).padStart(2, "0")}`,
          devices: 0,
        }))
      );
      expect(
        await activeDevicesSummary(db, staff, { range: summaryRange, now: NOW })
      ).toEqual({
        current: { wau: 0, mau: 0, avgDau30: 0, stickiness: null },
        previous: { wau: 0, mau: 0, avgDau30: 0, stickiness: null },
      });
    });
  });

  describe("partner impressions and taps", () => {
    const C1 = "c1000000-0000-4000-8000-000000000001";
    const C2 = "c1000000-0000-4000-8000-000000000002";
    const C3 = "c1000000-0000-4000-8000-000000000003";
    const C4 = "c1000000-0000-4000-8000-000000000004";
    const C5 = "c1000000-0000-4000-8000-000000000005";
    const C6 = "c1000000-0000-4000-8000-000000000006";
    const C7 = "c1000000-0000-4000-8000-000000000007";
    const C8 = "c1000000-0000-4000-8000-000000000008";
    const C9 = "c1000000-0000-4000-8000-000000000009";
    const C10 = "c1000000-0000-4000-8000-000000000010";
    const C11 = "c1000000-0000-4000-8000-000000000011";
    const C12 = "c1000000-0000-4000-8000-000000000012";
    const NONE = "c1000000-0000-4000-8000-0000000000ff";

    // One statement per batch of events: `n` sessions s<from>..s<to>, each
    // doing `event` once on `surface` at `at`.
    const events = (
      content: string,
      partner: string,
      event:
        | "impression"
        | "click"
        | "video_start"
        | "video_25"
        | "video_50"
        | "video_75"
        | "video_complete",
      surface: string,
      at: string,
      sessions: [number, number],
      prefix = "s"
    ) =>
      `INSERT INTO partner_content_events (content_id, partner_id, event, surface, session_id, device_id, user_id, timestamp)
       SELECT '${content}', '${partner}', '${event}', '${surface}', '${prefix}' || g, 'dev-' || g, 'user-' || g, '${at}'::timestamptz
       FROM generate_series(${sessions[0]}, ${sessions[1]}) g;`;

    beforeAll(async () => {
      const at = "2026-09-15T12:00:00Z";
      await conn.unsafe(`
        INSERT INTO partner_content VALUES
          ('${C2}', 'Flash sale'), ('${C3}', 'Click only'), ('${C4}', 'Hot item'),
          ('${C5}', 'Exactly half'), ('${C6}', 'Small sample'), ('${C7}', 'Other partner'),
          ('${C8}', 'Just over'), ('${C9}', 'Just half'), ('${C10}', 'Split periods'), ('${C11}', 'Barely over'),
          ('${C12}', 'QA Video Ad');

        -- C1 on the carousel: 10 impressions over 8 sessions, 3 taps from 2 of them.
        ${events(C1, P1, "impression", "carousel", at, [1, 8])}
        ${events(C1, P1, "impression", "carousel", at, [1, 2])}
        ${events(C1, P1, "click", "carousel", at, [1, 2])}
        ${events(C1, P1, "click", "carousel", at, [1, 1])}
        -- C1 on the feed: a second surface for the same item.
        ${events(C1, P1, "impression", "feed", "2026-09-16T12:00:00Z", [1, 2])}
        ${events(C1, P1, "click", "feed", "2026-09-16T12:00:00Z", [1, 1])}
        -- C1 in the previous period.
        ${events(C1, P1, "impression", "carousel", "2026-09-10T12:00:00Z", [1, 4])}
        ${events(C1, P1, "click", "carousel", "2026-09-10T12:00:00Z", [1, 1])}
        -- C2: a tap from a session that never saw it, and one that did not tap.
        ${events(C2, P1, "impression", "carousel", at, [1, 2])}
        ${events(C2, P1, "click", "carousel", at, [9, 9], "ghost")}
        -- C3: a tap and no impression at all.
        ${events(C3, P1, "click", "carousel", at, [1, 1])}
        -- C4: 60 sessions seen, 40 tapped (66.7%). C5: 60 seen, 30 tapped (50%).
        ${events(C4, P1, "impression", "carousel", at, [1, 60])}
        ${events(C4, P1, "click", "carousel", at, [1, 40])}
        ${events(C5, P1, "impression", "carousel", at, [1, 60])}
        ${events(C5, P1, "click", "carousel", at, [1, 30])}
        -- C6: every viewer tapped, but only 10 sessions.
        ${events(C6, P1, "impression", "carousel", at, [1, 10])}
        ${events(C6, P1, "click", "carousel", at, [1, 10])}
        -- C8: 100 seen, 51 tapped (51%, flagged). C9: 100 seen, 50 tapped (50%, not).
        ${events(C8, P1, "impression", "carousel", at, [1, 100])}
        ${events(C8, P1, "click", "carousel", at, [1, 51])}
        ${events(C9, P1, "impression", "carousel", at, [1, 100])}
        ${events(C9, P1, "click", "carousel", at, [1, 50])}
        -- C11: 4000 seen, 2001 tapped: 50.025%, flagged although it displays as 50.
        ${events(C11, P1, "impression", "carousel", at, [1, 4000])}
        ${events(C11, P1, "click", "carousel", at, [1, 2001])}
        -- C10: seen on the 10th (previous period), tapped on the 15th (current).
        ${events(C10, P1, "impression", "carousel", "2026-09-10T12:00:00Z", [1, 3])}
        ${events(C10, P1, "click", "carousel", at, [1, 3])}
        -- C7 belongs to the other partner: 50 sessions, 40 tapped.
        ${events(C7, P2, "impression", "carousel", at, [1, 50])}
        ${events(C7, P2, "click", "carousel", at, [1, 40])}
        -- C12 is a video: 10 saw it, 8 started, and 6/4/2/1 reached the
        -- quartiles and the end.
        ${events(C12, P1, "impression", "connect-brand-video", at, [1, 10])}
        ${events(C12, P1, "video_start", "connect-brand-video", at, [1, 8])}
        ${events(C12, P1, "video_25", "connect-brand-video", at, [1, 6])}
        ${events(C12, P1, "video_50", "connect-brand-video", at, [1, 4])}
        ${events(C12, P1, "video_75", "connect-brand-video", at, [1, 2])}
        ${events(C12, P1, "video_complete", "connect-brand-video", at, [1, 1])}
      `);
    });

    it("counts impressions, taps and sessions, and tap-through from sessions", async () => {
      const { current } = await partnerEventsSummary(db, partner1, {
        range,
        contentId: C1,
      });

      // carousel 10/3/8/2 plus feed 2/1/2/1: sessions are summed per surface.
      expect(current).toEqual({
        impressions: 12,
        taps: 4,
        sessionsSeen: 10,
        sessionsTapped: 3,
        tapThrough: 30,
        starts: 0,
        q25: 0,
        q50: 0,
        q75: 0,
        completes: 0,
        completionRate: null,
      });
    });

    it("gives 25 for 10 impressions, 3 taps, 8 sessions seen and 2 tapped", async () => {
      const rows = await partnerEventsByItem(db, partner1, {
        range,
        contentId: C1,
      });

      expect(rows.find((r) => r.surface === "carousel")).toEqual({
        contentId: C1,
        title: "Weekend offer",
        surface: "carousel",
        impressions: 10,
        taps: 3,
        sessionsSeen: 8,
        sessionsTapped: 2,
        tapThrough: 25,
        starts: 0,
        q25: 0,
        q50: 0,
        q75: 0,
        completes: 0,
        completionRate: null,
      });
    });

    it("counts a tap from a session that never saw the item, but not as a tapped session", async () => {
      const [row] = await partnerEventsByItem(db, partner1, {
        range,
        contentId: C2,
      });

      expect(row).toMatchObject({
        impressions: 2,
        taps: 1,
        sessionsSeen: 2,
        sessionsTapped: 0,
        tapThrough: 0,
      });
    });

    it("reports no tap-through, not NaN or 0, when nothing was seen", async () => {
      const [row] = await partnerEventsByItem(db, partner1, {
        range,
        contentId: C3,
      });
      const none = await partnerEventsSummary(db, partner1, {
        range,
        contentId: NONE,
      });

      expect(row).toMatchObject({
        impressions: 0,
        taps: 1,
        sessionsSeen: 0,
        tapThrough: null,
      });
      expect(none.current.tapThrough).toBeNull();
      expect(none.current.impressions).toBe(0);
    });

    it("gives an item on two surfaces two rows, most seen first", async () => {
      const rows = await partnerEventsByItem(db, partner1, {
        range,
        contentId: C1,
      });

      expect(rows.map((r) => [r.surface, r.impressions])).toEqual([
        ["carousel", 10],
        ["feed", 2],
      ]);
    });

    it("computes the previous period from the previous window", async () => {
      const { current, previous } = await partnerEventsSummary(db, partner1, {
        range,
        contentId: C1,
      });

      expect(previous).toEqual({
        impressions: 4,
        taps: 1,
        sessionsSeen: 4,
        sessionsTapped: 1,
        tapThrough: 25,
        starts: 0,
        q25: 0,
        q50: 0,
        q75: 0,
        completes: 0,
        completionRate: null,
      });
      expect(current.impressions).toBe(12);
    });

    it("gives every surface a series of every day, with zeros on quiet days", async () => {
      const days = await partnerEventsDaily(db, partner1, {
        range,
        contentId: C1,
      });

      expect(days).toHaveLength(14);
      for (const surface of ["carousel", "feed"]) {
        expect(days.filter((d) => d.surface === surface)).toHaveLength(7);
      }
      expect(
        days.find((d) => d.surface === "carousel" && d.date === "2026-09-15")
      ).toEqual({
        date: "2026-09-15",
        surface: "carousel",
        impressions: 10,
        taps: 3,
      });
      expect(
        days.find((d) => d.surface === "carousel" && d.date === "2026-09-14")
      ).toEqual({
        date: "2026-09-14",
        surface: "carousel",
        impressions: 0,
        taps: 0,
      });
      expect(
        days.find((d) => d.surface === "feed" && d.date === "2026-09-16")
      ).toMatchObject({ impressions: 2, taps: 1 });
    });

    it("returns no series when nothing happened", async () => {
      expect(
        await partnerEventsDaily(db, partner1, { range, contentId: NONE })
      ).toEqual([]);
    });

    it("lists only items above the tap-through and session thresholds", async () => {
      expect(OUTLIER_TAP_THROUGH).toBe(50);
      expect(OUTLIER_MIN_SESSIONS).toBe(50);

      const rows = await partnerEventsOutliers(db, staff, { range });

      // C11 is 50.025%: above 50 as the ratio stands, shown as 50 once rounded.
      // C8 (51% of 100), C4 (66.7% of 60) and C7 (80% of 50). C5 and C9 are
      // exactly 50%, C6 has too few sessions, C1 and C2 are neither.
      expect(
        rows.map((r) => [r.contentId, r.sessionsSeen, r.tapThrough])
      ).toEqual([
        [C11, 4000, 50],
        [C8, 100, 51],
        [C4, 60, 66.7],
        [C7, 50, 80],
      ]);
      expect(rows.find((r) => r.contentId === C4)).toMatchObject({
        partnerId: P1,
        title: "Hot item",
      });
    });

    it("counts video depth and rates completion against starts", async () => {
      const { current } = await partnerEventsSummary(db, partner1, {
        range,
        contentId: C12,
      });

      expect(current).toMatchObject({
        impressions: 10,
        starts: 8,
        q25: 6,
        q50: 4,
        q75: 2,
        completes: 1,
        completionRate: 12.5,
      });

      const rows = await partnerEventsByItem(db, partner1, {
        range,
        contentId: C12,
      });

      expect(rows[0]).toMatchObject({
        surface: "connect-brand-video",
        starts: 8,
        completes: 1,
        completionRate: 12.5,
      });
    });

    it("gives a partner nothing, and no error, for another partner's content id", async () => {
      const opts = { range, contentId: C7 };

      expect(await partnerEventsByItem(db, partner1, opts)).toEqual([]);
      expect(await partnerEventsDaily(db, partner1, opts)).toEqual([]);
      const { current } = await partnerEventsSummary(db, partner1, opts);
      expect(current).toEqual({
        impressions: 0,
        taps: 0,
        sessionsSeen: 0,
        sessionsTapped: 0,
        tapThrough: null,
        starts: 0,
        q25: 0,
        q50: 0,
        q75: 0,
        completes: 0,
        completionRate: null,
      });
    });

    it("does not count a tap as tapped when the impression was in the previous period", async () => {
      const { current, previous } = await partnerEventsSummary(db, partner1, {
        range,
        contentId: C10,
      });

      expect(current).toMatchObject({
        impressions: 0,
        taps: 3,
        sessionsSeen: 0,
        sessionsTapped: 0,
        tapThrough: null,
      });
      expect(previous).toMatchObject({
        impressions: 3,
        taps: 0,
        sessionsSeen: 3,
        sessionsTapped: 0,
        tapThrough: 0,
      });
    });

    it("never shows a partner another partner's rows", async () => {
      const items = await partnerEventsByItem(db, partner1, { range });
      const total = await partnerEventsSummary(db, partner1, { range });
      const days = await partnerEventsDaily(db, partner1, { range });

      expect(items.some((r) => r.contentId === C7)).toBe(false);
      // C1 12 (10 carousel + 2 feed), C2 2, C4 60, C5 60, C6 10, C8 100, C9 100, C11 4000, C12 10.
      expect(total.current.impressions).toBe(4354);
      expect(days.reduce((n, d) => n + d.impressions, 0)).toBe(4354);
    });

    it("gives staff every partner, or one by request", async () => {
      const all = await partnerEventsByPartner(db, staff, { range });
      const one = await partnerEventsSummary(db, staff, {
        range,
        partnerId: P2,
      });

      expect(
        all.map((r) => [r.partnerId, r.companyName, r.impressions])
      ).toEqual([
        [P1, "Shopwise", 4354],
        [P2, "FreshCart", 50],
      ]);
      expect(one.current).toMatchObject({
        impressions: 50,
        taps: 40,
        tapThrough: 80,
      });
    });
  });
});
