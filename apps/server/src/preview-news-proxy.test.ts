import { describe, expect, it } from "bun:test";
import {
  PREVIEW_PUBLISHED_NEWS_PATHS,
  proxyPreviewPublishedNews,
} from "./preview-news-proxy";

describe("preview published-news proxy", () => {
  it("forwards public category queries and safe headers", async () => {
    let capturedUrl: URL | undefined;
    let capturedInit: RequestInit | undefined;
    const payload = JSON.stringify({
      json: { cursor: null, forceRefresh: false },
    });
    const fakeFetch = (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = new URL(input.toString());
      capturedInit = init;
      return Promise.resolve(
        new Response('{"json":{"docs":[]}}', {
          headers: { "content-type": "application/json" },
        })
      );
    };
    const request = new Request("http://preview.local/rpc/news/categories", {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: "Bearer local-only",
        cookie: "session=local-only",
        "content-type": "application/json",
        "x-app-version": "2.8.0",
      },
      body: payload,
    });

    const response = await proxyPreviewPublishedNews(
      request,
      "https://api.newsspend.com",
      fakeFetch
    );

    expect(capturedUrl?.href).toBe(
      "https://api.newsspend.com/rpc/news/categories"
    );
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.headers).toEqual(
      new Headers({
        accept: "application/json",
        "content-type": "application/json",
        "x-app-version": "2.8.0",
      })
    );
    expect(capturedInit?.body).toBeInstanceOf(ArrayBuffer);
    expect(new TextDecoder().decode(capturedInit?.body as ArrayBuffer)).toBe(
      payload
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("does not proxy the new Home feed to the older production API", async () => {
    expect(PREVIEW_PUBLISHED_NEWS_PATHS.has("/rpc/news/feed")).toBe(false);
    const request = new Request("http://preview.local/rpc/news/feed", {
      method: "POST",
      body: "{}",
    });

    await expect(
      proxyPreviewPublishedNews(request, "https://api.newsspend.com", fetch)
    ).rejects.toThrow("not allowlisted");
  });

  it("rejects non-HTTPS upstream URLs", async () => {
    const request = new Request("http://preview.local/rpc/news/categories", {
      method: "POST",
      body: "{}",
    });

    await expect(
      proxyPreviewPublishedNews(request, "http://api.newsspend.com", fetch)
    ).rejects.toThrow("must use HTTPS");
  });
});
