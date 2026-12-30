import { homeRowsWithoutCmsArticles } from "../feedOrder";

describe("homeRowsWithoutCmsArticles", () => {
  it("removes CMS article and related-news rows but keeps API sections", () => {
    const rows = [
      { id: "cms-story", type: "article" },
      { id: "cms-related", _type: "relatedNews" },
      { id: "publisher-api", _type: "publisherNews" },
      { id: "event-api", _type: "events" },
      { id: "ad", _type: "ad" },
    ];

    expect(homeRowsWithoutCmsArticles(rows, true).map(({ id }) => id)).toEqual([
      "publisher-api",
      "event-api",
      "ad",
    ]);
  });

  it("continues to honor the Events feature switch", () => {
    const rows = [
      { id: "publisher-api", _type: "publisherNews" },
      { id: "event-api", _type: "events" },
    ];

    expect(homeRowsWithoutCmsArticles(rows, false).map(({ id }) => id)).toEqual(
      ["publisher-api"]
    );
  });
});
