// Learn more https://docs.expo.io/guides/customizing-metro
const { withRozenite } = require("@rozenite/metro");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const {
  withVarlockMetroConfig,
} = require("@varlock/expo-integration/metro-config");
const { withUniwindConfig } = require("uniwind/metro");
// const { withFacetpack } = require("@ecrindigital/facetpack");
// const { FileStore } = require("@expo/metro/metro-cache");
const _path = require("node:path");
const os = require("node:os");

// biome-ignore lint/correctness/noGlobalDirnameFilename: we can't use import.meta.dirname
const config = getSentryExpoConfig(__dirname);

config.resolver.unstable_enablePackageExports = true;
config.maxWorkers = Math.max(1, Math.floor(os.cpus().length * 0.5));

/**
 * `@sentry/browser` re-exports session replay from its root, so every
 * launch asset carries ~100 KB of replay code we never run (src/lib/sentry.ts
 * registers no replayIntegration). Stub the packages instead.
 */
const SENTRY_REPLAY_RE = /^@sentry\/replay(-canvas)?$/;
const resolveRequest = config.resolver.resolveRequest;
// Local browser preview only, never pushed.
const PREVIEW_STUBS =
  /^(expo-tracking-transparency(\/.*)?|react-native-google-mobile-ads|react-native-web-webview|expo-file-system(\/.*)?|react-native\/Libraries\/.*|react-native\/src\/private\/.*)$/;
// Native modules Expo Go does not include.
const GO_STUBS = [
  [/^react-native-mmkv$/, "mmkv.js"],
  [/^react-native-google-mobile-ads$/, "ads.js"],
  [/^@nandorojo\/galeria$/, "galeria.js"],
  [/^expo-observe(\/.*)?$/, "observe.js"],
  [/^(react-native-share|react-native-nitro-modules|@callstack\/liquid-glass|expo-insights)$/, "generic.js"],
];
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (process.env.EXPO_GO_PREVIEW && platform !== "web") {
    const found = GO_STUBS.find(([pattern]) => pattern.test(moduleName));
    if (found) {
      return {
        type: "sourceFile",
        filePath: _path.join(__dirname, "preview-stubs", found[1]),
      };
    }
  }
  if (
    platform === "web" &&
    PREVIEW_STUBS.test(moduleName) &&
    !context.originModulePath.includes("/node_modules/react-native/")
  ) {
    return {
      type: "sourceFile",
      filePath: _path.join(__dirname, "preview-web-stub.js"),
    };
  }
  return SENTRY_REPLAY_RE.test(moduleName)
    ? { type: "empty" }
    : (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

// Local Replit preview only: pass API calls to the sample server on this
// machine, so phones and the preview pane reach it on the same address.
if (process.env.EXPO_PUBLIC_PREVIEW) {
  const http = require("node:http");
  const enhance = config.server?.enhanceMiddleware;
  config.server = {
    ...config.server,
    enhanceMiddleware: (middleware, server) => {
      const next = enhance ? enhance(middleware, server) : middleware;
      return (req, res, done) => {
        // Own prefix: Replit already sends /api to another app in this project.
        if (!req.url.startsWith("/ns-preview/")) {
          return next(req, res, done);
        }
        // The sign-in client treats a base address with a path as its own
        // root, so put the server's auth path back for those calls.
        const rest = req.url.slice("/ns-preview".length);
        const path = /^\/(api|rpc)(\/|\?|$)/.test(rest) ? rest : `/api/auth${rest}`;
        const headers = { ...req.headers, origin: "news-spend://" };
        delete headers["expo-origin"];
        const upstream = http.request(
          { host: "127.0.0.1", port: 9100, path, method: req.method, headers },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          }
        );
        upstream.on("error", () => {
          res.writeHead(502);
          res.end("Preview server is not running");
        });
        req.pipe(upstream);
      };
    },
  };
}

// config.cacheStores = [
//   new FileStore({
//     root: path.join(__dirname, "node_modules", ".cache", "metro"),
//   }),
// ];

// Wrap with Uniwind first, then Rozenite, then varlock (outermost: resolves
// varlock/env subpath exports and initialises the ENV proxy in Metro).
module.exports = withVarlockMetroConfig(
  withRozenite(
    withUniwindConfig(config, {
      cssEntryFile: "./src/global.css",
      dtsFile: "./src/uniwind-types.d.ts",
    }),
    { enabled: process.env.WITH_ROZENITE === "true" }
  )
);
