import { createHash } from "node:crypto";
import type { Payload } from "payload";
import type { Opportunity, OpportunitySource } from "../../payload-types";
import { canonicalize } from "../engine";
import { DEFAULT_INTERESTS } from "../model";
import { OFFICIAL_SOURCES } from "./officialSources";
import {
  discoveryProvidersConfigured,
  type Extraction,
  extractOpportunity,
  missingKeys,
  type Page,
  type ProviderConfig,
  ProviderError,
  providerConfig,
  readPage,
  searchWeb,
} from "./providers";
import { type DiscoveryQuery, defaultQueries } from "./queries";

const QUERIES_PER_RUN = 5;
const WEBSITES_PER_RUN = 5;
const RECHECKS_PER_RUN = 3;
const TRUST = { official: 3, verified: 2, unverified: 1 };
const LINK_HINT =
  /scholar|job|career|vacan|grant|fund|intern|fellow|apply|opportunit|program|competition|volunteer|immigra/i;

export type DiscoveryReport = {
  created: number;
  duplicates: number;
  skipped: number;
  changed: number;
  errors: string[];
};

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

function words(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((word) => word.length > 1)
  );
}

/** Word overlap between two titles, from 0 to 1. */
export function titleSimilarity(a: string, b: string): number {
  const left = words(a);
  const right = words(b);
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / (left.size + right.size - shared || 1);
}

export function isSameOpportunity(
  a: { title: string; provider: string; deadline?: string | null },
  b: { title: string; provider: string; deadline?: string | null }
): boolean {
  const sameDate =
    !(a.deadline && b.deadline) ||
    a.deadline.slice(0, 10) === b.deadline.slice(0, 10);
  // Different years or cohorts are different opportunities.
  const numbers = (value: string) =>
    (value.match(/\d+/g) ?? []).sort().join(",");
  return (
    sameDate &&
    numbers(a.title) === numbers(b.title) &&
    a.provider.trim().toLowerCase() === b.provider.trim().toLowerCase() &&
    titleSimilarity(a.title, b.title) >= 0.8
  );
}

function safeUrl(value: string): string | null {
  try {
    return canonicalize(value);
  } catch {
    return null;
  }
}

const alternates = (doc: Opportunity): string[] =>
  Array.isArray(doc.alternateUrls)
    ? doc.alternateUrls.filter((u): u is string => typeof u === "string")
    : [];

type Run = {
  payload: Payload;
  config: ProviderConfig;
  categories: { key: string; preferences: string[] }[];
  sources: OpportunitySource[];
  known: Opportunity[];
  budget: number;
  autoPublishDiscoveries: boolean;
  report: DiscoveryReport;
};

function isKnown(run: Run, url: string): boolean {
  return run.known.some(
    (doc) => doc.canonicalUrl === url || alternates(doc).includes(url)
  );
}

const sourceHost = (source: OpportunitySource) =>
  new URL(source.feedUrl).hostname;

const AUTO_PUBLISH_REVIEW_NOTE =
  "Automatically approved for feed publication by the discovery setting. Ownership and trust remain unverified; admins can review, pause or reject this source.";

/** Keep source trust unverified even when discovery is set to publish automatically. */
async function sourceFor(
  run: Run,
  url: string,
  category: string
): Promise<OpportunitySource> {
  const { origin, hostname } = new URL(url);
  const matches = run.sources.filter((s) => sourceHost(s) === hostname);
  const existing = matches.find((s) => s.status === "approved") ?? matches[0];
  if (existing) {
    if (run.autoPublishDiscoveries && existing.status === "pending") {
      const reviewNotes = [
        existing.reviewNotes?.trim(),
        AUTO_PUBLISH_REVIEW_NOTE,
      ]
        .filter(Boolean)
        .join("\n");
      const updated = (await run.payload.update({
        collection: "opportunity-sources",
        id: existing.id,
        data: { status: "approved", reviewNotes },
      })) as OpportunitySource;
      Object.assign(existing, updated);
    }
    return existing;
  }
  const created = (await run.payload.create({
    collection: "opportunity-sources",
    data: {
      title: hostname,
      feedUrl: canonicalize(origin),
      sourceType: "website",
      category,
      status: run.autoPublishDiscoveries ? "approved" : "pending",
      trust: "unverified",
      ownershipReview: "unreviewed",
      ...(run.autoPublishDiscoveries
        ? { reviewNotes: AUTO_PUBLISH_REVIEW_NOTE }
        : {}),
    },
  })) as OpportunitySource;
  run.sources.push(created);
  return created;
}

async function store(
  run: Run,
  url: string,
  page: Page,
  found: Extraction,
  category: string
): Promise<void> {
  const expired =
    found.deadline !== null &&
    Date.parse(`${found.deadline}T23:59:59Z`) <= Date.now();
  // Closed finds would only clutter the staff review queue.
  if (expired) {
    run.report.skipped++;
    return;
  }
  const source = await sourceFor(run, url, category);
  const title = found.title as string;
  const provider = found.organization ?? source.title;
  const duplicate = run.known.find((doc) =>
    isSameOpportunity(
      { title, provider, deadline: found.deadline },
      { title: doc.title, provider: doc.provider, deadline: doc.deadline }
    )
  );
  if (duplicate) {
    const previous =
      typeof duplicate.source === "object"
        ? duplicate.source
        : run.sources.find((s) => s.id === duplicate.source);
    // An approved, more authoritative page becomes the primary link.
    const promote =
      source.status === "approved" &&
      TRUST[source.trust] > TRUST[previous?.trust ?? "unverified"];
    const publishExisting =
      run.autoPublishDiscoveries && duplicate.reviewStatus !== "rejected";
    const others = new Set([...alternates(duplicate), url]);
    if (promote) {
      others.add(duplicate.canonicalUrl);
      others.delete(url);
    }
    const updated = (await run.payload.update({
      collection: "opportunities",
      id: duplicate.id,
      data: {
        alternateUrls: [...others].slice(0, 20),
        ...(promote ? { canonicalUrl: url, source: source.id } : {}),
        ...(publishExisting
          ? {
              status: "published",
              reviewStatus: "not-required",
              publishedAt: new Date().toISOString(),
            }
          : {}),
      },
    })) as Opportunity;
    Object.assign(duplicate, updated);
    run.report.duplicates++;
    return;
  }
  const publish = run.autoPublishDiscoveries && source.status === "approved";
  const categories = [category, ...found.otherCategories]
    .filter((key, i, all) => all.indexOf(key) === i)
    .filter((key) => run.categories.some((c) => c.key === key))
    .slice(0, 3);
  const allowed = run.categories
    .filter((c) => categories.includes(c.key))
    .flatMap((c) => c.preferences);
  const details = Object.fromEntries(
    Object.entries({
      Eligibility: found.eligibility,
      Funding: found.funding,
      Country: found.country,
      "Opportunity Type": found.opportunityType,
      "Application Link": found.applicationUrl,
    }).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );
  const published = Date.parse(found.publicationDate ?? "");
  const created = (await run.payload.create({
    collection: "opportunities",
    data: {
      title,
      summary: found.description as string,
      canonicalUrl: url,
      category,
      categories,
      kind: found.kind,
      status: publish ? "published" : "draft",
      reviewStatus: publish ? "not-required" : "pending",
      source: source.id,
      provider,
      location: found.location ?? found.country ?? "",
      preferences: found.subcategories.filter((s) => allowed.includes(s)),
      details,
      // End of the stated day, so the item stays open on its deadline.
      deadline: found.deadline ? `${found.deadline}T23:59:59.000Z` : null,
      publishedAt: new Date(
        published <= Date.now() ? published : Date.now()
      ).toISOString(),
      extraction: { ...found },
      contentHash: hash(page.markdown),
      lastCheckedAt: new Date().toISOString(),
    },
  })) as Opportunity;
  run.known.push(created);
  run.report.created++;
}

function noteError(run: Run, context: string, error: unknown): void {
  if (error instanceof ProviderError && error.fatal) {
    throw error;
  }
  run.report.errors.push(
    `${context}: ${error instanceof Error ? error.message : "failed"}`.slice(
      0,
      300
    )
  );
}

async function processPage(run: Run, url: string, hint: string): Promise<void> {
  const host = new URL(url).hostname;
  const matches = run.sources.filter((s) => sourceHost(s) === host);
  const blocked =
    matches.length > 0 &&
    matches.every((s) => s.status === "rejected" || s.status === "paused");
  if (blocked || isKnown(run, url) || run.budget <= 0) {
    return;
  }
  run.budget--;
  try {
    const page = await readPage(run.config, url);
    const found = await extractOpportunity(
      run.config,
      url,
      page,
      run.categories
    );
    const category = run.categories.some((c) => c.key === found.category)
      ? (found.category as string)
      : run.categories.some((c) => c.key === hint)
        ? hint
        : null;
    if (
      !(found.isOpportunity && found.title && found.description && category)
    ) {
      run.report.skipped++;
      return;
    }
    await store(run, url, page, found, category);
  } catch (error) {
    noteError(run, url, error);
  }
}

/** Add any approved starting site that the CMS does not have yet. */
async function addOfficialSources(run: Run): Promise<void> {
  const hosts = new Set(run.sources.map(sourceHost));
  for (const [category, title, url] of OFFICIAL_SOURCES) {
    const feedUrl = canonicalize(url);
    if (hosts.has(new URL(feedUrl).hostname)) {
      continue;
    }
    const created = (await run.payload.create({
      collection: "opportunity-sources",
      data: {
        title,
        feedUrl,
        sourceType: "website",
        category,
        status: "approved",
        trust: "official",
        ownershipReview: "official-domain",
      },
    })) as OpportunitySource;
    run.sources.push(created);
  }
}

/** Follow same-site links from approved website sources. */
async function crawlWebsites(run: Run): Promise<void> {
  const websites = run.sources
    .filter((s) => s.status === "approved" && s.sourceType === "website")
    .sort((a, b) =>
      (a.lastFetchedAt ?? "").localeCompare(b.lastFetchedAt ?? "")
    )
    .slice(0, WEBSITES_PER_RUN);
  // Leave half of the remaining pages for searches.
  const reserve = Math.floor(run.budget / 2);
  for (const source of websites) {
    if (run.budget <= reserve) {
      return;
    }
    run.budget--;
    let lastError: string | null = null;
    try {
      const page = await readPage(run.config, source.feedUrl);
      const links = [
        ...new Set(
          page.links
            .map(safeUrl)
            .filter(
              (link): link is string =>
                link !== null &&
                new URL(link).hostname === sourceHost(source) &&
                LINK_HINT.test(new URL(link).pathname) &&
                !isKnown(run, link)
            )
        ),
      ].slice(0, Math.max(0, Math.min(2, run.budget - reserve)));
      for (const link of links) {
        await processPage(run, link, source.category);
      }
    } catch (error) {
      noteError(run, source.feedUrl, error);
      lastError = error instanceof Error ? error.message : "Crawl failed";
    }
    await run.payload.update({
      collection: "opportunity-sources",
      id: source.id,
      data: { lastFetchedAt: new Date().toISOString(), lastError },
    });
  }
}

/** Re-read the oldest checked items; a changed deadline goes back to staff. */
async function recheckPages(run: Run): Promise<void> {
  const dayAgo = Date.now() - 86_400_000;
  const due = run.known
    .filter(
      (doc) =>
        doc.contentHash &&
        doc.status !== "expired" &&
        doc.reviewStatus !== "rejected" &&
        Date.parse(doc.lastCheckedAt ?? "") < dayAgo
    )
    .sort((a, b) =>
      (a.lastCheckedAt ?? "").localeCompare(b.lastCheckedAt ?? "")
    )
    .slice(0, RECHECKS_PER_RUN);
  for (const doc of due) {
    if (run.budget <= 0) {
      return;
    }
    run.budget--;
    const data: Record<string, unknown> = {
      lastCheckedAt: new Date().toISOString(),
    };
    const extraction = (doc.extraction ?? {}) as Record<string, unknown>;
    try {
      const page = await readPage(run.config, doc.canonicalUrl);
      const contentHash = hash(page.markdown);
      if (contentHash !== doc.contentHash) {
        const found = await extractOpportunity(
          run.config,
          doc.canonicalUrl,
          page,
          run.categories
        );
        data.contentHash = contentHash;
        if ((found.deadline ?? null) !== (doc.deadline?.slice(0, 10) ?? null)) {
          data.reviewStatus = "pending";
          data.extraction = {
            ...extraction,
            pageChange: {
              deadline: found.deadline,
              quote: found.deadlineQuote,
            },
          };
          run.report.changed++;
        }
      }
    } catch (error) {
      noteError(run, doc.canonicalUrl, error);
    }
    await run.payload.update({
      collection: "opportunities",
      id: doc.id,
      data,
    });
  }
}

/**
 * One bounded discovery pass. Every page read counts against maxPagesPerRun, so
 * provider spend per run has a hard ceiling.
 */
export async function runDiscovery(
  payload: Payload,
  options: { config?: ProviderConfig; force?: boolean } = {}
): Promise<DiscoveryReport | null> {
  const settings = await payload.findGlobal({ slug: "opportunity-settings" });
  const missing = options.config ? [] : missingKeys();
  const enabled = settings.aiDiscoveryEnabled ?? missing.length === 0;
  if (!(enabled || options.force)) {
    return null;
  }
  const interval = (settings.discoveryIntervalHours ?? 6) * 3_600_000;
  const last = Date.parse(settings.lastDiscoveryAt ?? "");
  if (!options.force && Date.now() - last < interval) {
    return null;
  }
  const report: DiscoveryReport = {
    created: 0,
    duplicates: 0,
    skipped: 0,
    changed: 0,
    errors: [],
  };
  const finish = async (data: Record<string, unknown> = {}) => {
    await payload.updateGlobal({
      slug: "opportunity-settings",
      data: {
        ...data,
        lastDiscoveryReport: [
          `New: ${report.created}. Duplicates merged: ${report.duplicates}. Skipped (closed or not an opportunity): ${report.skipped}. Changed pages: ${report.changed}.`,
          ...report.errors.slice(0, 20),
        ].join("\n"),
      },
    });
    return report;
  };
  if (missing.length) {
    report.errors.push(`Add these server secrets: ${missing.join(", ")}`);
    return finish();
  }
  // Claim the slot before spending anything, so overlapping workers back off.
  await payload.updateGlobal({
    slug: "opportunity-settings",
    data: { lastDiscoveryAt: new Date().toISOString() },
  });

  const [interests, sources, known] = await Promise.all([
    payload.find({
      collection: "opportunity-interests",
      where: { active: { equals: true } },
      limit: 100,
    }),
    payload.find({
      collection: "opportunity-sources",
      limit: 0,
      pagination: false,
      depth: 0,
    }),
    payload.find({
      collection: "opportunities",
      sort: "-createdAt",
      limit: 2000,
      depth: 1,
    }),
  ]);
  const run: Run = {
    payload,
    config: options.config ?? providerConfig(),
    categories: (interests.docs.length
      ? interests.docs
      : DEFAULT_INTERESTS
    ).map((item) => ({
      key: item.key,
      preferences: Array.isArray(item.preferences)
        ? (item.preferences as string[])
        : [],
    })),
    sources: sources.docs as OpportunitySource[],
    known: known.docs as Opportunity[],
    budget: settings.maxPagesPerRun ?? 10,
    autoPublishDiscoveries:
      settings.autoPublishOfficial ?? discoveryProvidersConfigured(),
    report,
  };

  const custom: DiscoveryQuery[] = (settings.discoveryQueries ?? []).map(
    (row) => ({ category: row.category, query: row.query })
  );
  const queries = custom.length
    ? custom
    : defaultQueries(new Date(Date.now() + 120 * 86_400_000).getFullYear());
  let cursor = settings.discoveryCursor ?? 0;
  try {
    // Re-checks and approved sites go first so new searches cannot starve them.
    await addOfficialSources(run);
    await recheckPages(run);
    await crawlWebsites(run);
    for (let i = 0; i < Math.min(QUERIES_PER_RUN, queries.length); i++) {
      if (run.budget <= 0) {
        break;
      }
      const item = queries[cursor % queries.length] as DiscoveryQuery;
      cursor++;
      // Share what is left fairly between the remaining searches.
      const share = Math.ceil(run.budget / (QUERIES_PER_RUN - i));
      try {
        const urls = (await searchWeb(run.config, item.query))
          .map(safeUrl)
          .filter((url): url is string => url !== null && !isKnown(run, url))
          .slice(0, share);
        for (const url of urls) {
          await processPage(run, url, item.category);
        }
      } catch (error) {
        noteError(run, `Search "${item.query}"`, error);
      }
    }
  } catch (error) {
    report.errors.push(
      error instanceof Error ? `Stopped: ${error.message}` : "Stopped"
    );
  }
  return finish({ discoveryCursor: cursor % queries.length });
}
