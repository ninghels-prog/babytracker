"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../js/bruits.js");

test("chaque bruit est court, audible, sans valeur fausse, et toujours le même", () => {
  for (const nom of B.NOMS) {
    const x = B.fabriquer(nom), s = x.length / B.FREQUENCE;
    let max = 0;
    for (const v of x) { assert.ok(Number.isFinite(v), nom); max = Math.max(max, Math.abs(v)); }
    assert.ok(max > 0.1 && max <= 0.601, nom + " " + max);
    assert.ok(s > 0.3 && s < 2.7, nom + " " + s);
    assert.ok(Math.abs(x[0]) < 0.001 && Math.abs(x[x.length - 1]) < 0.001, nom);
    assert.deepEqual(B.fabriquer(nom), x, nom);
  }
});
