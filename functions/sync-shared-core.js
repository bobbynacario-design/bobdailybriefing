"use strict";

// Copy the shared browser/server modules from lib/ into this package.
//
// The front end loads lib/*.js with a <script> tag and the deployed functions
// bundle cannot reach outside its own directory, so each shared module needs a
// twin here. Every one is written with a UMD-style tail that assigns both a
// global and module.exports, which is what lets the same file serve both.
//
// Runs on pretest and precheck, and on every functions deploy through the
// predeploy hook in firebase.json. That hook is what matters: deploys are run as
// `firebase deploy --only functions:…` from the repo root, which never triggers
// npm's own "predeploy" script, so before the hook a lib/ edit could reach
// production with the server still on the old copy.

const fs = require("node:fs");
const path = require("node:path");

const SHARED = ["scout-core.js", "command-center-core.js", "briefing-prompt-core.js", "daily-boost.js", "intelligence-search-core.js", "weekly-review-core.js",
  "daybook-calendar-core.js", "flights-core.js", "life-records-core.js", "pse-research-core.js", "health-core.js", "checkup-core.js", "lifestyle-core.js",
  "report-passages.js", "report-questions.js"];

const libDir = path.resolve(__dirname, "..", "lib");
SHARED.forEach((name) => {
  const source = path.resolve(libDir, name);
  const target = path.resolve(__dirname, name);
  fs.writeFileSync(target, fs.readFileSync(source, "utf8"));
});
fs.copyFileSync(path.resolve(libDir, "../reports/mindanao-eq-2026.html"), path.join(__dirname,"research-mindanao.html"));
console.log("synced shared cores into Functions source: " + SHARED.join(", "));
