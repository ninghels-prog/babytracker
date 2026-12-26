const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../js/rappels.js");

test("agenda : un rappel par jour, à l'heure locale, avec une alarme", () => {
  const t = P.agenda([{ cle: "repas-midi", titre: "Repas à midi : Léa, Tom", heure: "10:00" }, { cle: "sommeil-nuit", titre: "Dodo la nuit", heure: "21:30" }], 30, new Date(2026, 11, 31, 12, 0));
  assert.ok(t.startsWith("BEGIN:VCALENDAR\r\n") && t.endsWith("END:VCALENDAR\r\n") && !/[^\r]\n/.test(t));
  assert.match(t, /DTSTART:20270101T100000\r\n/, "déjà passé aujourd'hui : demain, même l'an prochain");
  assert.match(t, /DTSTART:20261231T213000\r\n/);
  assert.match(t, /SUMMARY:Repas à midi : Léa\\, Tom\r\n/);
  assert.equal(t.match(/RRULE:FREQ=DAILY;COUNT=30\r\n/g).length, 2);
  assert.equal(t.match(/BEGIN:VALARM/g).length, 2);
  assert.ok(!/COUNT/.test(P.agenda([{ cle: "x", titre: "y", heure: "10:00" }], null, new Date())));
});

test("agenda : une ligne longue est coupée sans casser une lettre, un retour à la ligne ne crée pas de champ", () => {
  const titre = "é".repeat(120), t = P.agenda([{ cle: "x", titre: titre + "\nATTENDEE:a", heure: "10:00" }], null, new Date());
  for (const l of t.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75);
  assert.ok(t.replace(/\r\n /g, "").includes("SUMMARY:" + titre + "\\nATTENDEE:a\r\n"));
});
