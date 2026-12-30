// Expo Go preview only: stands in for native code Expo Go does not ship.
const stub = new Proxy(function Stub() {}, {
  apply: () => null,
  construct: () => stub,
  get: (t, key) => {
    if (key === "__esModule") return true;
    if (key === "then" || key === "$$typeof") return undefined;
    if (key === Symbol.toPrimitive || key === "toString") return () => "";
    return key === "prototype" ? t.prototype : stub;
  },
});
module.exports = stub;
