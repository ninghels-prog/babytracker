const test = require("node:test");
const assert = require("node:assert/strict");
const V = require("../js/verrou.js");
const T = Date.UTC(2026, 11, 26, 18), H = 3600000;

test("le code : forme, vérification, et rien de lisible", async () => {
  for (const [c, bon] of [["1234", true], ["12345678", true], ["123", false], ["123456789", false], ["12a4", false], ["", false]]) assert.equal(V.formeValable(c), bon, c);
  const v = await V.creer("4821");
  assert.ok(!JSON.stringify(v).includes("4821"));
  assert.equal((await V.essayer(v, "4821", T)).juste, true);
  assert.equal((await V.essayer(v, "4822", T)).juste, false);
});
test("pause d'une minute après cinq erreurs", async () => {
  let v = await V.creer("4821");
  for (let i = 0; i < 4; i++) v = (await V.essayer(v, "0000", T)).verrou;
  assert.equal(V.attente(v, T), 0);
  v = (await V.essayer(v, "0000", T)).verrou;
  assert.equal(V.attente(v, T), 60000);
  assert.equal(V.attente(v, T + 60000), 0);
});
test("code oublié : retiré après 24 h, sauf si le bon code est saisi avant", async () => {
  const v = Object.assign(await V.creer("4821"), { retraitDemandeLe: T });
  assert.ok(V.actif(v, T + 23 * H));
  assert.equal(V.actif(v, T + 24 * H), null);
  const annule = (await V.essayer(v, "4821", T + H)).verrou;
  assert.ok(V.actif(annule, T + 48 * H));
  assert.equal(V.actif(undefined, T), null);
});
