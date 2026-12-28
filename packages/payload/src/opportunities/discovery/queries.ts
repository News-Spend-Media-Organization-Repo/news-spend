export type DiscoveryQuery = { category: string; query: string };

const TOPICS: [string, string][] = [
  ["jobs", "job openings applications Nigeria Africa remote"],
  ["education", "scholarships open for Nigerian and African students"],
  ["immigration", "official immigration program announcement Canada UK"],
  ["funding", "grants call for applications Africa Nigeria"],
  ["business", "startup accelerator applications African entrepreneurs"],
  ["technology", "technology training program applications Africa"],
  ["internships", "internship fellowship applications Africans"],
  ["events", "competition hackathon conference call for entries Africa"],
  ["career", "professional development certification program Africa free"],
  ["community", "volunteer program applications Nigeria international"],
  ["comedy", "comedy competition call for entries Africa"],
  ["communication", "journalism communication fellowship applications Africa"],
  ["ai", "artificial intelligence program applications Africa"],
  ["immigration", "government announces visa and immigration changes"],
  ["technology", "technology funding and program announcements Africa"],
];

export function defaultQueries(year: number): DiscoveryQuery[] {
  return TOPICS.map(([category, topic]) => ({
    category,
    query: /announc/.test(topic)
      ? `${topic} ${year} official`
      : `${topic} ${year} apply before deadline official`,
  }));
}
