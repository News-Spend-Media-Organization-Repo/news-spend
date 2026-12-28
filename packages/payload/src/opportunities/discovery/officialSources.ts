/**
 * First-party sites approved as the starting set. Discovery adds any that are
 * missing; pause or reject one in the CMS to stop it (a deleted one returns).
 */
export const OFFICIAL_SOURCES: [
  category: string,
  title: string,
  url: string,
][] = [
  ["jobs", "UN Careers", "https://careers.un.org"],
  ["jobs", "African Union careers", "https://jobs.au.int"],
  [
    "education",
    "Commonwealth Scholarships",
    "https://cscuk.fcdo.gov.uk/scholarships",
  ],
  ["education", "PTDF Nigeria", "https://ptdf.gov.ng"],
  [
    "immigration",
    "Canada IRCC",
    "https://www.canada.ca/en/immigration-refugees-citizenship.html",
  ],
  [
    "immigration",
    "UK visas and immigration",
    "https://www.gov.uk/browse/visas-immigration",
  ],
  ["immigration", "Australia Home Affairs", "https://immi.homeaffairs.gov.au"],
  ["immigration", "USCIS", "https://www.uscis.gov/newsroom"],
  [
    "funding",
    "Tony Elumelu Foundation",
    "https://www.tonyelumelufoundation.org",
  ],
  [
    "funding",
    "Grand Challenges",
    "https://gcgh.grandchallenges.org/challenges",
  ],
  ["funding", "TETFund", "https://tetfund.gov.ng"],
  ["business", "Bank of Industry Nigeria", "https://www.boi.ng"],
  [
    "business",
    "Africa's Business Heroes",
    "https://africabusinessheroes.org/en",
  ],
  ["business", "SMEDAN", "https://smedan.gov.ng"],
  ["technology", "Google for Startups", "https://startup.google.com/programs"],
  [
    "internships",
    "Mandela Washington Fellowship",
    "https://www.mandelawashingtonfellowship.org",
  ],
  ["events", "Hult Prize", "https://www.hultprize.org"],
  ["events", "Zindi", "https://zindi.world/competitions"],
  ["career", "Microsoft Learn", "https://learn.microsoft.com/en-us/training"],
  [
    "career",
    "Mastercard Foundation",
    "https://mastercardfdn.org/en/what-we-do",
  ],
  ["community", "VSO", "https://www.vsointernational.org/volunteer-with-vso"],
  ["community", "LEAP Africa", "https://leapafrica.org"],
  [
    "communication",
    "UNESCO",
    "https://www.unesco.org/en/communication-information",
  ],
  ["ai", "Deep Learning Indaba", "https://deeplearningindaba.com"],
  ["ai", "Data Science Nigeria", "https://datasciencenigeria.org"],
];
