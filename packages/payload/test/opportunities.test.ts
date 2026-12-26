import { describe, expect, it } from "bun:test";
import { opportunityCollections } from "../src/collections/Opportunities";
import { resolveNotificationUrl } from "../src/lib/notification-link";
import {
  canonicalize,
  learnedInterests,
  rankOpportunities,
} from "../src/opportunities/engine";
import { classifyContent, isPublicIPv4 } from "../src/opportunities/ingestion";
import type {
  OpportunityContent,
  OpportunityProfile,
} from "../src/opportunities/model";
import {
  DEFAULT_PROFILE,
  forYouRecipients,
  readProfile,
} from "../src/opportunities/model";

const now = Date.parse("2026-11-15T12:00:00Z");
const profile: OpportunityProfile = {
  ...DEFAULT_PROFILE,
  interests: ["jobs"],
  personalized: true,
  consent: true,
};
const item = (
  id: string,
  changes: Partial<OpportunityContent> = {}
): OpportunityContent => ({
  id,
  title: `Opportunity ${id}`,
  summary: "A useful opportunity",
  category: "jobs",
  kind: "opportunity",
  canonicalUrl: `https://example.org/${id}`,
  provider: "Official provider",
  location: "Canada",
  preferences: [],
  details: {},
  deadline: null,
  publishedAt: "2026-11-14T12:00:00Z",
  trust: "official",
  popularity: 0,
  ...changes,
});

describe("For You notification recipients", () => {
  const profileWith = (
    changes: Partial<OpportunityProfile["notifications"]>,
    rest: Partial<OpportunityProfile> = {}
  ) => ({
    ...DEFAULT_PROFILE,
    consent: true,
    personalized: true,
    notifications: { ...DEFAULT_PROFILE.notifications, ...changes },
    ...rest,
  });

  it("sends a deadline reminder to a reader with no profile row", () => {
    expect(forYouRecipients(["reader"], new Map(), "deadlines")).toEqual([
      "reader",
    ]);
  });

  it("does not send a digest to a reader with no profile row", () => {
    expect(forYouRecipients(["reader"], new Map(), "discovery")).toEqual([]);
    expect(forYouRecipients(["reader"], new Map(), "opportunities")).toEqual(
      []
    );
  });

  it("honours a stored opt-out and a pause", () => {
    const profiles = new Map([
      ["opted-out", profileWith({ deadlines: false })],
      ["paused", profileWith({ deadlines: true, paused: true })],
      ["opted-in", profileWith({ deadlines: true })],
    ]);
    expect(
      forYouRecipients(
        ["opted-out", "paused", "opted-in"],
        profiles,
        "deadlines"
      )
    ).toEqual(["opted-in"]);
  });

  it("requires consent and personalization for discovery", () => {
    const profiles = new Map([
      ["no-consent", profileWith({ discovery: true }, { consent: false })],
      ["consented", profileWith({ discovery: true })],
    ]);
    expect(
      forYouRecipients(["no-consent", "consented"], profiles, "discovery")
    ).toEqual(["consented"]);
  });
});

describe("For You ranking", () => {
  it("prioritizes explicit interests", () => {
    const result = rankOpportunities(
      [item("other", { category: "funding" }), item("job")],
      profile,
      [],
      now
    );
    expect(result[0]?.id).toBe("job");
    expect(result[0]).not.toHaveProperty("score");
  });
  it("removes expired opportunities but retains items without a deadline", () => {
    expect(
      rankOpportunities(
        [item("expired", { deadline: "2026-11-14" }), item("open")],
        profile,
        [],
        now
      ).map((i) => i.id)
    ).toEqual(["open"]);
  });
  it("deduplicates canonical URLs and prefers the official source", () => {
    const result = rankOpportunities(
      [
        item("blog", {
          canonicalUrl: "https://example.org/program?utm_source=blog",
          trust: "unverified",
        }),
        item("official", { canonicalUrl: "https://example.org/program" }),
      ],
      profile,
      [],
      now
    );
    expect(result.map((i) => i.id)).toEqual(["official"]);
  });
  it("targets 80/20 discovery when sufficient content exists", () => {
    const content = Array.from({ length: 30 }, (_, i) =>
      item(String(i), { category: i < 20 ? "jobs" : "funding" })
    );
    const result = rankOpportunities(content, profile, [], now).slice(0, 20);
    expect(result.filter((i) => i.discovery)).toHaveLength(4);
  });
  it("does not use inferred interests when consent is off", () => {
    const result = rankOpportunities(
      [item("a"), item("b", { category: "funding" })],
      { ...profile, consent: false },
      [{ opportunityId: "a", category: "jobs", action: "dismiss" }],
      now
    );
    expect(result).toHaveLength(2);
    expect(
      result.every(
        (i) => !i.discovery && i.reason === "Latest and trending opportunities"
      )
    ).toBe(true);
  });
  it("honors not interested when personalization is enabled", () => {
    expect(
      rankOpportunities(
        [item("a")],
        profile,
        [{ opportunityId: "a", category: "jobs", action: "dismiss" }],
        now
      )
    ).toEqual([]);
  });
  it("keeps selected interests intact when behaviour changes", () => {
    rankOpportunities(
      [item("a", { category: "education" })],
      profile,
      [{ opportunityId: "a", category: "education", action: "save" }],
      now
    );
    expect(profile.interests).toEqual(["jobs"]);
  });
  it("bounds learned interest strength", () => {
    expect(
      learnedInterests(
        Array.from({ length: 100 }, () => ({
          opportunityId: "a",
          category: "jobs",
          action: "more" as const,
        }))
      )
    ).toEqual({ jobs: 30 });
  });
  it("rejects insecure URLs", () => {
    expect(() => canonicalize("http://example.org")).toThrow();
    expect(() => canonicalize("https://user:password@example.org")).toThrow();
  });
  it("recovers safely from malformed stored profiles", () => {
    expect(readProfile(null)).toEqual(DEFAULT_PROFILE);
    expect(
      readProfile({
        interests: ["jobs", 123],
        preferences: { jobs: ["IT & Digital", false] },
      }).interests
    ).toEqual(["jobs"]);
  });
});
describe("Source safety", () => {
  it("blocks private and special-use IP addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "::1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
    ]) {
      expect(isPublicIPv4(ip)).toBe(false);
    }
    expect(isPublicIPv4("8.8.8.8")).toBe(true);
  });
  it("classifies common opportunity types without inventing deadlines", () => {
    expect(
      classifyContent(
        "Graduate Scholarship",
        "Apply for tuition funding",
        "technology"
      )
    ).toBe("education");
    expect(
      classifyContent("Express Entry Update", "New immigration program", "jobs")
    ).toBe("immigration");
    expect(classifyContent("Announcement", "A provider update", "career")).toBe(
      "career"
    );
  });
});
describe("Consumer data access", () => {
  it("does not allow public writes to any For You collection", async () => {
    for (const collection of opportunityCollections) {
      for (const op of ["create", "update", "delete"] as const) {
        const access = collection.access?.[op];
        expect(
          typeof access === "function"
            ? await access({ req: { user: null } } as never)
            : access
        ).toBe(false);
      }
    }
  });
  it("scopes private records to the current user", async () => {
    const access = opportunityCollections.find(
      (c) => c.slug === "saved-opportunities"
    )?.access?.read;
    expect(
      typeof access === "function"
        ? await access({
            req: { user: { id: "u1", collection: "users" } },
          } as never)
        : null
    ).toEqual({ user: { equals: "u1" } });
  });
});

it("lets reminder and digest alerts open an opportunity", () => {
  expect(
    resolveNotificationUrl({
      url: "https://link.newsspend.com/for-you/opportunity/abc",
    })
  ).toEqual({ url: "for-you/opportunity/abc" });
});
