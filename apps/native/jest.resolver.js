/**
 * jest-expo resolves through @react-native/jest-preset's resolver, which keeps
 * `.native.*` files — correct for React Native, wrong for react-native-worklets,
 * whose `.native` implementation talks to a native module jest never loads
 * (`Cannot read properties of undefined (reading 'loadUnpackers')`).
 *
 * Worklets ships a resolver that strips native extensions for exactly this;
 * we chain it in front and fall back to the preset resolver for anything that
 * only exists as a `.native` file.
 */
const presetResolver = require("@react-native/jest-preset/jest/resolver.js");
const fs = require("node:fs");
const path = require("node:path");

const isWorkletsRequest = (value) =>
  typeof value === "string" && value.includes("react-native-worklets");

/**
 * EventFilters.tsx and eventFilters.ts differ only by case. On a
 * case-insensitive disk, Jest's resolver can open the other one, so a relative
 * import without an extension is matched against the directory's exact names
 * first.
 */
function exactCaseFile(request, basedir) {
  if (!request.startsWith(".") || path.extname(request)) {
    return null;
  }
  const base = path.resolve(path.dirname(basedir), request);
  const dir = path.dirname(base);
  const name = path.basename(base);
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const matches = entries.filter((entry) => entry.startsWith(`${name}.`));
  if (matches.length !== 1) {
    return null;
  }
  const candidate = path.join(dir, matches[0]);
  try {
    return fs.statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

module.exports = (request, options) => {
  const exact = exactCaseFile(request, options.basedir);
  if (exact) {
    return exact;
  }

  if (isWorkletsRequest(request) || isWorkletsRequest(options.basedir)) {
    try {
      return options.defaultResolver(request, {
        ...options,
        extensions: options.extensions?.filter(
          (extension) => !extension.includes("native")
        ),
      });
    } catch {
      // every path under this request is `.native`-only; use the preset rules
    }
  }

  return presetResolver(request, options);
};
