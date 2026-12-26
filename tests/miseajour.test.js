const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const M = require("../js/miseajour.js");
const lire = (f) => readFileSync(join(__dirname, "..", f), "utf8");

test("le même numéro de version partout", () => {
  assert.equal(M.lireVersion(lire("sw.js")), M.VERSION);
  assert.ok(lire("README.md").includes("version " + M.VERSION));
});

test("chaque script de la page est gardé hors ligne", () => {
  const sw = lire("sw.js");
  for (const [, f] of lire("index.html").matchAll(/<script src="([^"]+)"/g)) assert.ok(sw.includes('"' + f + '"'), f);
});

test("comparer les versions par leurs nombres", () => {
  for (const [a, b, oui] of [["0.10.0", "0.9.0", true], ["0.9.0", "0.10.0", false], ["1.0.0", "0.99.9", true], ["0.18.0", "0.18.0", false], ["0.18.1", "0.18.0", true]]) assert.equal(M.plusRecente(a, b), oui, a + " > " + b);
  assert.equal(M.lireVersion("page d'erreur"), null);
});
