// Local browser preview only: stands in for packages with no web build.
const noAd = { isLoaded: false, load: () => undefined, show: () => undefined };
const useNoAd = () => noAd;
const stub = new Proxy(function Stub() {}, {
  apply: () => null,
  construct: () => stub,
  get: (_t, key) => {
    if (key === "__esModule") return true;
    if (key === "then" || key === "$$typeof") return undefined;
    if (key === Symbol.toPrimitive || key === "toString") return () => "";
    if (key === "prototype") return {};
    // Ad hooks: nothing is ever loaded in a browser.
    if (typeof key === "string" && /^use[A-Z]/.test(key)) return useNoAd;
    return stub;
  },
});
module.exports = stub;
