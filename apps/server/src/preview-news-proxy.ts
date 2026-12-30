const ALLOWED_RESPONSE_HEADERS = [
  "cache-control",
  "content-type",
  "retry-after",
];
export const PREVIEW_PUBLISHED_NEWS_PATHS = new Set([
  "/rpc/news/categories",
  "/rpc/news/all",
]);
type Fetcher = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

/**
 * Preview-only, read-only bridge for Home's published news query.
 * Deliberately forwards no cookies or authorization from the local preview.
 */
export async function proxyPreviewPublishedNews(
  request: Request,
  apiOrigin: string,
  fetchImpl: Fetcher = fetch
): Promise<Response> {
  if (request.method !== "POST") {
    throw new Error("Published news queries accept POST requests only.");
  }
  const path = new URL(request.url).pathname;
  if (!PREVIEW_PUBLISHED_NEWS_PATHS.has(path)) {
    throw new Error("This published news query is not allowlisted.");
  }

  const apiBase = new URL(apiOrigin);
  if (apiBase.protocol !== "https:") {
    throw new Error("The published news API must use HTTPS.");
  }

  const headers = new Headers();
  for (const name of ["accept", "content-type", "x-app-version"]) {
    const value = request.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  const upstream = await fetchImpl(new URL(path, apiBase), {
    method: "POST",
    headers,
    body: await request.arrayBuffer(),
  });

  const responseHeaders = new Headers();
  for (const name of ALLOWED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) {
      responseHeaders.set(name, value);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
