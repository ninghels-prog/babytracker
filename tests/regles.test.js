const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../js/regles.js");

const T = new Date("2026-12-26T12:00:00+01:00");
const meta = { personneId: "per-1", appareilId: "app-1" };
const evt = (id, enfantId, type, heuresAvant, details, plus) => Object.assign({
  id, enfantId, saisieGroupeeId: null, type, debut: R.versIso(+T - heuresAvant * 3600000), fin: null,
  details, note: "", suivi: R.suiviNeuf(meta, T) }, plus);
const bib = (id, enf, h, prep, bus) => evt(id, enf, "biberon", h, { lait: null, mlProposes: prep, mlBus: bus, regurgite: false });
const tetee = (id, enf, h) => evt(id, enf, "allaitement", h, { minGauche: 10, minDroite: null, regurgite: false });
function docAvec(evenements) {
  const { doc } = R.documentVide(T);
  doc.enfants = ["lea", "tom"].map((id) => ({ id, fratrieId: doc.fratries[0].id, prenom: id, couleur: "bleu",
    dateNaissance: "2026-11-02", datePrevue: null, statut: "actif", suivi: R.suiviNeuf(meta, T) }));
  doc.evenements = evenements;
  return doc;
}

test("versIso garde l'instant et le décalage", () => {
  const s = R.versIso(T);
  assert.equal(Date.parse(s), +T);
  assert.match(s, /[+-]\d\d:\d\d$/);
});

test("le total compte le lait bu, pas le lait préparé, et sépare les tétées", () => {
  const r = R.resumeEnfant([bib("a", "lea", 1, 100, 90), bib("b", "lea", 5, 120, 70), tetee("c", "lea", 3), bib("d", "tom", 2, 100, 100)], "lea", T);
  assert.deepEqual(r.total24h, { ml: 160, biberons: 2, tetees: 1 });
  assert.equal(r.repas.id, "a");
});

test("les repas de plus de 24 h et les saisies supprimées sont exclus", () => {
  const efface = R.reviser(bib("b", "lea", 2, 100, 100), { supprimeLe: R.versIso(T) }, meta, T);
  const r = R.resumeEnfant([bib("a", "lea", 24, 100, 100), efface, bib("c", "lea", 23.9, 50, 50)], "lea", T);
  assert.equal(r.total24h.ml, 50);
  assert.equal(r.repas.id, "c");
});

test("corriger un repas met le total à jour et augmente la révision", () => {
  const a = bib("a", "lea", 1, 100, 100);
  const b = R.reviser(a, { details: { ...a.details, mlBus: 60 } }, meta, T);
  assert.equal(b.suivi.revision, 2);
  assert.equal(R.consommation([b]).ml, 60);
  assert.equal(a.details.mlBus, 100);
});

test("annuler une suppression restaure l'événement avec une révision plus haute", () => {
  const a = bib("a", "lea", 1, 100, 100);
  const s = R.reviser(a, { supprimeLe: R.versIso(T) }, meta, T);
  const r = R.reviser(s, { supprimeLe: null }, meta, T);
  assert.equal(r.suivi.supprimeLe, null);
  assert.equal(r.suivi.revision, 3);
  assert.equal("supprimeLe" in r, false);
});

test("sommeil en cours distingué du sommeil terminé", () => {
  const r = R.resumeEnfant([evt("s", "lea", "sommeil", 2, { periode: "sieste" }),
    evt("t", "lea", "sommeil", 6, { periode: "nuit" }, { fin: R.versIso(+T - 5 * 3600000) })], "lea", T);
  assert.equal(r.sommeilEnCours.id, "s");
  assert.equal(r.sommeil.id, "t");
});

test("saisies impossibles refusées", () => {
  assert.equal(R.erreurEvenement(bib("a", "lea", 1, 100, 0), T), null);
  assert.ok(R.erreurEvenement(bib("a", "lea", 1, 100, 110), T));
  assert.ok(R.erreurEvenement(bib("a", "lea", 1, 100, -10), T));
  assert.ok(R.erreurEvenement(bib("a", "lea", 1, NaN, 0), T));
  assert.ok(R.erreurEvenement(bib("a", "lea", -1, 100, 90), T));
  assert.ok(R.erreurEvenement(evt("c", "lea", "couche", 1, { urine: false, selles: false }), T));
  assert.ok(R.erreurEvenement(evt("s", "lea", "sommeil", 1, {}, { fin: R.versIso(+T - 7200000) }), T));
});

test("durées lisibles", () => {
  assert.equal(R.duree(30000), "< 1 min");
  assert.equal(R.duree(12 * 60000), "12 min");
  assert.equal(R.duree(130 * 60000), "2 h 10");
  assert.equal(R.duree(180 * 60000), "3 h");
  assert.equal(R.duree(72 * 3600000), "3 jours");
});

test("fusion : la révision la plus haute gagne et une suppression ne revient pas", () => {
  const a = bib("a", "lea", 1, 100, 100);
  const local = docAvec([R.reviser(a, { supprimeLe: R.versIso(T) }, meta, T)]);
  const recu = JSON.parse(JSON.stringify({ ...local, evenements: [a, bib("b", "tom", 1, 80, 80)] }));
  const { doc, bilan } = R.fusionner(local, recu);
  assert.deepEqual(bilan, { ajoutes: 1, misAJour: 0, conflits: 0 });
  assert.ok(doc.evenements.find((e) => e.id === "a").suivi.supprimeLe);
  assert.equal(R.fusionner(recu, local).bilan.misAJour, 1);
});

test("fusion : même révision, contenu différent, le conflit est compté et les deux téléphones gardent la même version", () => {
  const local = docAvec([bib("a", "lea", 1, 100, 100)]);
  const recu = JSON.parse(JSON.stringify(local));
  assert.equal(R.fusionner(local, recu).bilan.conflits, 0);
  recu.evenements[0].details.mlBus = 50;
  const r = R.fusionner(local, recu);
  assert.equal(r.bilan.conflits, 1);
  assert.deepEqual(R.fusionner(recu, local).doc.evenements, r.doc.evenements);
  assert.deepEqual([r.doc.evenements[0].details.mlBus, r.doc.evenements[0].ecartee.details.mlBus].sort(), [100, 50]);
});

test("fichiers de sauvegarde abîmés refusés", () => {
  const bon = docAvec([bib("a", "lea", 1, 100, 100)]);
  const abime = (f) => { const d = JSON.parse(JSON.stringify(bon)); f(d); return R.erreurDocument(d); };
  assert.equal(R.erreurDocument(bon), null);
  assert.ok(R.erreurDocument(null));
  assert.ok(R.erreurDocument([]));
  assert.ok(abime((d) => delete d.enfants));
  assert.ok(abime((d) => { d.evenements[0].enfantId = "inconnu"; }));
  assert.ok(abime((d) => { d.evenements[0].details.mlBus = "100"; }));
  assert.ok(abime((d) => { d.enfants[0].couleur = "x"; }));
  assert.ok(abime((d) => { d.evenements.push(d.evenements[0]); }));
  assert.match(abime((d) => { d.versionFormat = 3; }), /plus récente/);
});

test("âge", () => {
  assert.equal(R.age("2026-12-25", T), "1 jour");
  assert.equal(R.age("2026-11-02", T), "7 semaines");
  assert.equal(R.age("2026-06-27", T), "5 mois");
  assert.equal(R.age("2027-01-10", T), "");
});

test("l'échelle du biberon suit l'âge corrigé et s'agrandit au besoin", () => {
  const max = (dateNaissance, datePrevue, q) => R.echelleBiberon({ dateNaissance, datePrevue }, T, q || 0).max;
  assert.equal(max("2026-12-10", null), 120);
  assert.equal(max("2026-11-02", null), 240);
  assert.equal(max("2026-11-02", "2026-12-20"), 120);
  assert.equal(max("2026-11-02", "2027-01-20"), 120);
  assert.equal(max("2026-05-01", null), 330);
  assert.equal(max(null, null), 240);
  assert.equal(max("2026-12-10", null, 121), 240);
  assert.equal(max("2026-12-10", null, 9999), 500);
});

test("jauges facultatives : absentes ou de 1 à 5", () => {
  const c = (q) => R.erreurEvenement(evt("c", "lea", "couche", 1, { urine: true, selles: false, quantiteUrine: q }), T);
  assert.ok(R.erreurEvenement(evt("c", "lea", "couche", 1, { urine: false, selles: true, quantiteSelles: 6 }), T));
  for (const q of [undefined, null, 1, 5]) assert.equal(c(q), null);
  for (const q of [0, 6, "3", 2.5]) assert.ok(c(q));
});

test("l'ordre des enfants ne dépend pas du stockage", () => {
  const e = (id, prenom, ordre) => ({ id, prenom, ordre });
  const noms = (l) => R.trierEnfants(l).map((x) => x.prenom).join();
  const l = [e("z", "Zoé", 1), e("a", "Adam", 2), e("m", "Tom"), e("n", "Léa")];
  assert.equal(noms(l), "Léa,Tom,Zoé,Adam");
  assert.equal(noms(l.slice().reverse()), "Léa,Tom,Zoé,Adam");
});

test("rot : oui, non ou non noté", () => {
  const b = (rot) => { const e = bib("a", "lea", 1, 100, 100); e.details.rot = rot; return R.erreurEvenement(e, T); };
  for (const r of [undefined, null, "oui", "non"]) assert.equal(b(r), null);
  for (const r of [true, "", "peut-être"]) assert.ok(b(r));
});

test("type de repas choisi d'avance : seulement par un réglage", () => {
  const p = (a, b) => R.repasRegle({ allaite: a }, b);
  assert.deepEqual([p(null, null), p(true, null), p(null, true), p(null, false), p(false, true)], [null, null, "allaitement", "biberon", "biberon"]);
});

test("repas proposé : enfant, puis appareil, puis dernier repas", () => {
  const p = (allaite, qui, repas, biberon) => { const r = R.repasPropose({ allaite }, qui, repas, biberon); return r.type + "/" + r.lait; };
  const art = bib("a", "lea", 1, 100, 100); art.details.lait = "artificiel";
  assert.equal(p(undefined, null, null, null), "biberon/maternel");
  assert.equal(p(null, true, null, null), "allaitement/maternel");
  assert.equal(p(true, false, null, art), "biberon/maternel");
  assert.equal(p(false, true, tetee("t", "lea", 1), null), "biberon/artificiel");
  assert.equal(p(null, null, tetee("t", "lea", 1), art), "allaitement/artificiel");
});

test("postérieur : de 0 (rien vu) à 5, ou non noté", () => {
  const c = (n) => R.erreurEvenement(evt("c", "lea", "couche", 1, { urine: true, posterieurRougeur: n, posterieurBoutons: n }), T);
  for (const n of [undefined, null, 0, 5]) assert.equal(c(n), null);
  for (const n of [-1, 6, "2"]) assert.ok(c(n));
});

test("bilan du jour : sommeil coupé à minuit, chevauchements comptés une fois", () => {
  const h = (j, hh, mm) => new Date(2026, 11, j, hh, mm || 0);
  const som = (id, a, b) => evt(id, "lea", "sommeil", 0, {}, { debut: R.versIso(a), fin: b && R.versIso(b) });
  const l = [som("a", h(24, 22), h(25, 6)), som("b", h(25, 5), h(25, 7)), som("c", h(25, 23), null)];
  const H = 3600000, now = h(26, 2);
  assert.equal(R.bilanJour(l, h(24, 12), now).sommeil, 2 * H);
  assert.equal(R.bilanJour(l, h(25, 12), now).sommeil, 8 * H);
  assert.equal(R.bilanJour(l, h(26, 12), now).sommeil, 2 * H);
});

test("bilan du jour : couches, repas et rots", () => {
  const J = new Date(2026, 11, 26, 9);
  const a = (e) => Object.assign(e, { debut: R.versIso(J) });
  const rot = a(bib("a", "lea", 0, 100, 80)); rot.details.rot = "oui";
  const l = [rot, a(tetee("t", "lea", 0)), a(evt("c", "lea", "couche", 0, { urine: true, selles: true, posterieurRougeur: 2, posterieurBoutons: null })),
    a(evt("d", "lea", "couche", 0, { urine: true, selles: false, posterieurRougeur: 0 }))];
  assert.deepEqual(R.bilanJour(l, J, J), { biberon: 1, tetee: 1, lange: 2, pipi: 2, caca: 1, peau: 1, rot: 1, temperature: 0, medicament: 0, soin: 0, visite: 0, etape: 0, pot: 0, marque: 0, tempMax: null, ml: 80, sommeil: 0,
    jeu: 0, decouverte: 0, promenade: 0, histoire: 0, livre: 0, bain: 0, toilette: 0, cheveux: 0, visage: 0, yeux: 0, nez: 0, oreilles: 0, dents: 0, ongles: 0, genitales: 0, nombril: 0, creme: 0, ecran: 0, autre: 0, joyeux: 0, rit: 0, calme: 0, calin: 0, fatigue: 0, agite: 0, boude: 0, pleure: 0 });
  assert.equal(R.bilanJour(l, R.decalerJour(J, 1), J).lange, 0);
});

test("changement d'heure : les jours se suivent et durent leur vraie durée", { skip: process.env.TZ !== "Europe/Brussels" }, () => {
  const d = new Date(2026, 9, 25);
  assert.equal(R.decalerJour(d, 1) - d, 25 * 3600000);
  assert.equal(R.versIso(R.decalerJour(new Date(2026, 2, 29), 1)).slice(0, 10), "2026-03-30");
  const nuit = evt("n", "lea", "sommeil", 0, {}, { debut: R.versIso(new Date(2026, 9, 24, 22)), fin: R.versIso(new Date(2026, 9, 25, 6)) });
  assert.equal(R.bilanJour([nuit], d, T).sommeil, 7 * 3600000);
});

test("le rot se propose 15 minutes après le repas, pas plus", () => {
  const M = 60000;
  const repas = (e, minAvant, creeAvant) => { e.debut = R.versIso(+T - minAvant * M); if (creeAvant === null) delete e.suivi.creeLe; else e.suivi.creeLe = R.versIso(+T - creeAvant * M); return e; };
  const b = (m, c) => R.peutNoterRot(repas(bib("a", "lea", 0, 100, 100), m, c), T);
  assert.equal(b(14, 14), true);
  assert.equal(b(15, 15), false);
  assert.equal(b(35, 14), true, "biberon commencé il y a 35 min, enregistré il y a 14 min");
  assert.equal(b(35, 15), false);
  assert.equal(b(180, 1), false, "repas noté longtemps après");
  assert.equal(b(20, null), false, "ancienne saisie");
  const t = repas(tetee("t", "lea", 0), 20, null);
  assert.equal(R.peutNoterRot(t, T), true, "tétée de 10 min commencée il y a 20 min");
  t.details.rot = "oui";
  assert.equal(R.peutNoterRot(t, T), false);
});

test("une sauvegarde de l'ancien format est convertie, sans être modifiée sur place", () => {
  const v1 = docAvec([bib("a", "lea", 1, 100, 100)]);
  v1.versionFormat = 1; delete v1.soins; v1.personnes = [{ id: "p", nom: "Parent", compteId: null }];
  assert.ok(R.erreurDocument(v1));
  assert.equal(R.erreurDocument(R.migrer(v1)), null);
  assert.equal(R.migrer(v1).personnes[0].nom, "Responsable 1");
  assert.equal(v1.versionFormat, 1);
  assert.equal(R.migrer(null), null);
});

test("température et médicament : saisies contrôlées", () => {
  const t = (valeur) => R.erreurEvenement(evt("t", "lea", "temperature", 1, { valeur, methode: null }), T);
  for (const v of [30, 37.4, 45]) assert.equal(t(v), null);
  for (const v of [null, NaN, 3.7, 374, "37"]) assert.ok(t(v));
  const m = (nom, dose, unite) => R.erreurEvenement(evt("m", "lea", "medicament", 1, { nom, dose, unite }), T);
  assert.equal(m("Vitamine D", null, null), null);
  assert.equal(m("Vitamine D", 0.5, "ml"), null);
  for (const a of [["", 1, "ml"], ["A", 1, null], ["A", 0, "ml"], ["A", NaN, "ml"], ["A", -1, "ml"]]) assert.ok(m(...a), String(a));
});

test("liste de soins par enfant ou pour tous, et dernière fois du bon enfant", () => {
  const s = R.suiviNeuf(meta, T), g = "medicament";
  const l = [{ id: "1", genre: g, nom: "Zinc", enfantId: null, suivi: s }, { id: "2", genre: "soin", nom: "Bandage", enfantId: "tom", suivi: s },
    { id: "3", genre: g, nom: "zinc ", enfantId: "lea", suivi: s }, { id: "4", genre: g, nom: "Vieux", enfantId: null, suivi: { ...s, supprimeLe: s.modifieLe } }];
  assert.deepEqual(R.soinsPour(l, "tom").map((m) => m.nom), ["Bandage", "Zinc"]);
  assert.equal(R.soinsPour(l, "lea").length, 1);
  const p = (id, enf, h, nom, type) => evt(id, enf, type || g, h, { nom, dose: null, unite: null });
  const e = [p("a", "lea", 5, "Paracétamol"), p("b", "lea", 2, "paracetamol "), p("c", "tom", 1, "Paracétamol"), p("d", "lea", 1, "Paracétamol", "soin")];
  assert.equal(R.derniereFois(e, "lea", g, "PARACÉTAMOL").id, "b");
  assert.equal(R.derniereFois(e, "tom", g, "Zinc"), null);
  assert.equal(R.erreurEvenement(evt("s", "lea", "soin", 1, { nom: "Bandage" }), T), null);
  assert.ok(R.erreurEvenement(evt("s", "lea", "soin", 1, { nom: " " }), T));
});

test("soins prévus : bon enfant, bon jour, bon soin", () => {
  const N = new Date(2026, 11, 26, 12), s = R.suiviNeuf(meta, N);
  const p = (enfantId, fois) => ({ enfantId, fois: fois || null, dose: null, unite: null });
  const l = [{ id: "1", genre: "soin", nom: "Attelle", enfantId: null, suivi: s, prevus: [p("lea", 2)] }, { id: "2", genre: "medicament", nom: "Fer", enfantId: "tom", suivi: s, prevus: [p("tom")] },
    { id: "3", genre: "soin", nom: "Bain", enfantId: null, suivi: s }, { id: "4", genre: "soin", nom: "Vieux", enfantId: null, suivi: { ...s, supprimeLe: s.modifieLe }, prevus: [p("lea")] }];
  const e = (id, enf, nom, h, j) => Object.assign(evt(id, enf, "soin", 0, { nom }), { debut: R.versIso(new Date(2026, 11, j || 26, h)) });
  const r = R.soinsPrevus(l, [e("a", "lea", "attelle", 9), e("b", "tom", "Attelle", 9), e("c", "lea", "Attelle", 9, 25), e("d", "lea", "Attelle", 8)], "lea", N);
  assert.deepEqual(r.map((x) => [x.soin.nom, x.notes.map((n) => n.id).join()]), [["Attelle", "d,a"]]);
  assert.equal(R.soinsPrevus(l, [], "tom", N)[0].notes.length, 0);
  assert.equal(R.erreurPrevu(p("lea", 3)), null);
  assert.ok(R.erreurPrevu(p("lea", 25)));
  assert.ok(R.erreurPrevu({ enfantId: "lea", fois: null, dose: 2, unite: null }));
  const d = docAvec([]); d.soins = [l[0]];
  assert.equal(R.erreurDocument(d), null);
  d.soins = [{ ...l[0], prevus: [p("inconnu")] }];
  assert.ok(R.erreurDocument(d));
});

test("qualificatif d'un responsable : libre, facultatif, sans effet sur les anciens fichiers", () => {
  const d = docAvec([]), p = d.personnes[0];
  for (const [v, bon] of [[undefined, true], [null, true], ["Marraine de cœur", true], ["", false], ["x".repeat(41), false], [3, false]]) {
    p.qualite = v;
    assert.equal(R.erreurDocument(d) === null, bon, String(v));
  }
});

test("accès admin : un droit par personne, et jamais zéro admin", () => {
  const d = docAvec([]), N = new Date(), un = d.personnes[0], deux = R.nouvelleResponsable("per_2", 2, meta, N);
  d.personnes.push(deux); d.acces.push({ id: "acc_2", personneId: "per_2", role: "edition", portee: "tout", fratrieIds: [] });
  assert.deepEqual(R.admins(d), [un]);
  assert.equal(R.erreurDocument(d), null);
  un.suivi.supprimeLe = R.versIso(N);
  assert.deepEqual(R.admins(d), [deux]);
  un.suivi.supprimeLe = null;
  const recu = structuredClone(d); recu.acces[1] = { ...recu.acces[1], role: "admin", suivi: R.suiviNeuf(meta, N) };
  assert.equal(R.fusionner(d, recu).doc.acces[1].role, "admin");
  assert.equal(R.fusionner(recu, d).doc.acces[1].role, "admin");
  d.acces[1].role = "chef";
  assert.ok(R.erreurDocument(d));
});

test("loisirs : contrôle, logo et bilan", () => {
  const l = (activite, nom, minutes) => evt("x", "lea", "loisir", 1, { activite, nom: nom ?? null, minutes: minutes ?? null });
  for (const e of [l("jeu"), l("ecran", null, 20), l("autre", "Musique", 720)]) assert.equal(R.erreurEvenement(e), null);
  for (const e of [l("sport"), l("autre"), l("autre", " "), l("jeu", "x"), l("livre", null, 0), l("livre", null, 721)]) assert.ok(R.erreurEvenement(e));
  assert.deepEqual(R.logosDe(l("promenade")), ["promenade"]);
  const N = new Date(2026, 11, 26, 12), e = Object.assign(l("ecran", null, 20), { debut: R.versIso(new Date(2026, 11, 26, 9)) });
  const b = R.bilanJour([e], N, N);
  assert.equal(b.ecran, 1); assert.equal(b.jeu, 0);
});
test("conseils sur les écrans : tranche d'âge", () => {
  const N = new Date(2026, 11, 26, 12);
  for (const [d, t] of [["2026-11-01", 0], ["2024-12-27", 0], ["2024-12-26", 2], ["2021-12-27", 2], ["2021-12-26", 5], [null, null]]) assert.equal(R.trancheEcran(d, N), t, d);
});

test("repas mixte : parties réunies, total additionné, un seul rot", () => {
  const N = new Date(2026, 11, 26, 12), q = { debut: R.versIso(new Date(+N - 5 * 60000)), repasId: "rep_1" };
  const l = [Object.assign(bib("b", "lea", 0, 60, 60), q, { rangRepas: 2 }), Object.assign(tetee("t", "lea", 0), q, { rangRepas: 0 }), Object.assign(bib("c", "lea", 0, 40, 30), q, { rangRepas: 1 }), Object.assign(bib("x", "tom", 0, 90, 90), q), bib("y", "lea", 5, 80, 80)];
  assert.deepEqual(R.repasEntier(l, l[0]).map((e) => e.id), ["t", "c", "b"]);
  assert.deepEqual(R.repasEntier(l, l[4]).map((e) => e.id), ["y"]);
  const t = R.consommation(R.repasEntier(l, l[0]));
  assert.equal(t.ml, 90); assert.equal(t.tetees, 1); assert.equal(t.biberons, 2);
  assert.equal(R.erreurEvenement(l[0]), null);
  assert.ok(R.erreurEvenement(Object.assign({}, l[0], { repasId: 3 })));
  assert.equal(R.rotProposable([l[0], l[1]], N), true);
  l[0].details.rot = "oui";
  assert.equal(R.rotProposable([l[0], l[1]], N), false);
});

test("marque du lait : datée au premier biberon, sans tenir compte de la casse", () => {
  const m = (id, h, marque, lait) => { const e = bib(id, "lea", h, 90, 90); e.details.lait = lait || "artificiel"; e.details.marque = marque; return e; };
  const l = [m("d", 1, "Marque B"), m("a", 9, "Marque A"), m("b", 7, "marque a "), m("c", 5, "Marque B"), m("x", 6, null), m("z", 6, "Marque C", "maternel")];
  const c = R.changementsLait(l);
  assert.deepEqual(c.map((x) => [x.id, x.marque, x.avant]), [["a", "Marque A", null], ["c", "Marque B", "Marque A"]]);
  assert.deepEqual(R.changementsLait([bib("v", "lea", 1, 90, 90)]), []);
  assert.equal(R.erreurEvenement(l[0]), null);
  assert.ok(R.erreurEvenement(m("e", 1, " ")));
});

test("lait par défaut de la fiche enfant, sein choisi sans durée", () => {
  assert.equal(R.repasPropose({ allaite: false, laitDefaut: "maternel" }, null, null, null).lait, "maternel");
  assert.equal(R.repasPropose({ allaite: true, laitDefaut: "artificiel" }, null, null, null).lait, "artificiel");
  const t = tetee("t", "lea", 1); t.details = { seinGauche: true, seinDroit: false, minGauche: null, minDroite: null, regurgite: false };
  assert.equal(R.erreurEvenement(t), null);
  t.details.seinGauche = "oui"; assert.ok(R.erreurEvenement(t));
});

test("habitudes : la remarque attend, puis s'efface", () => {
  const N = new Date(2026, 11, 26, 12), a = (min) => R.versIso(new Date(+N - min * 60000));
  const ev = (type, deb, fin, d) => ({ id: type + deb, enfantId: "lea", type, debut: a(deb), fin: fin === undefined ? null : a(fin), details: Object.assign({ regurgite: false }, d), note: "", suivi: { supprimeLe: null } });
  const lea = { id: "lea", habitudes: [{ apres: "sommeil", prevoir: "repas" }, { apres: "loisir", prevoir: "sommeil" }] };
  const n = (...l) => R.attentes(l, lea, N).map((h) => h.prevoir).join();
  assert.equal(n(), "");
  assert.equal(n(ev("sommeil", 90, 20)), "repas");
  assert.equal(n(ev("sommeil", 90)), "", "encore endormi");
  assert.equal(n(ev("sommeil", 90, 20), ev("biberon", 10)), "", "repas noté");
  assert.equal(n(ev("sommeil", 90, 20), ev("biberon", 100)), "repas", "repas d'avant le dodo");
  assert.equal(n(ev("sommeil", 300, 181)), "", "plus de trois heures");
  assert.equal(n(ev("loisir", 30, undefined, { minutes: 20 })), "sommeil");
  assert.equal(n(ev("loisir", 10, undefined, { minutes: 20 })), "", "jeu en cours");
  assert.equal(n(ev("loisir", 30, undefined, { minutes: null }), ev("sommeil", 40)), "", "dort déjà");
  assert.deepEqual(R.attentes([ev("sommeil", 90, 20)], { id: "lea" }, N), []);
  for (const h of [null, { apres: "repas", prevoir: "repas" }, { apres: "x", prevoir: "repas" }, { prevoir: "repas" }, { prevoir: "repas", moment: "aube" }]) assert.equal(R.habitudeValide(h), false);
});

test("supprimer un enfant : tout le sien part, rien des autres", () => {
  const { doc, meta } = R.documentVide(T), su = () => R.suiviNeuf(meta, T);
  const enf = (id, prenom) => ({ id, fratrieId: null, statut: "actif", ordre: 1, prenom, couleur: "bleu", allaite: null, dateNaissance: null, datePrevue: null, suivi: su() });
  const ev = (id, enfantId) => Object.assign(bib(id, enfantId, 1, 90, 90), { saisieGroupeeId: "grp_1", suivi: su() });
  const prevu = (enfantId) => ({ enfantId, fois: 1, dose: null, unite: null });
  Object.assign(doc, { enfants: [enf("lea", "Léa"), enf("tom", "Tom")], evenements: [ev("a", "lea"), ev("b", "tom"), ev("c", "lea")],
    soins: [{ id: "s1", genre: "soin", nom: "Bandage", enfantId: "lea", suivi: su() }, { id: "s2", genre: "soin", nom: "Bain", enfantId: null, prevus: [prevu("lea"), prevu("tom")], suivi: su() }] });
  assert.equal(R.erreurDocument(doc), null);
  const avant = JSON.stringify(doc), sauvegarde = JSON.parse(avant);
  const apres = R.supprimerEnfant(doc, "lea", meta, T);
  assert.equal(JSON.stringify(doc), avant, "l'original n'est pas modifié");
  assert.equal(R.erreurDocument(apres), null);
  assert.deepEqual([apres.enfants.map((e) => e.id), apres.evenements, apres.soins.map((s) => s.id), apres.soins[0].prevus], [["tom"], [doc.evenements[1]], ["s2"], [prevu("tom")]]);
  assert.ok(!/Léa|Bandage/.test(JSON.stringify(apres)));
  assert.deepEqual(Object.keys(apres.espace.supprimes[0]), ["enfantId", "le"]);

  assert.deepEqual(R.supprimesDans(apres, sauvegarde).map((x) => x.enfant.prenom), ["Léa"]);
  const sans = R.fusionnerSans(apres, sauvegarde, [], meta, T);
  assert.deepEqual([sans.doc.enfants.length, sans.doc.evenements.length, sans.doc.soins.length, sans.bilan.ajoutes, sans.doc.espace.supprimes.length], [1, 1, 1, 0, 1]);
  const avec = R.fusionnerSans(apres, sauvegarde, ["lea"], meta, T).doc;
  assert.deepEqual([avec.enfants.length, avec.evenements.length, avec.soins.length, avec.soins.find((s) => s.id === "s2").prevus.length, avec.espace.supprimes.length], [2, 3, 2, 2, 0]);
  assert.equal(R.erreurDocument(avec), null);
});

test("tétée : une appréciation par sein, et un total seulement si les deux durées sont notées", () => {
  const t = tetee("t", "lea", 1);
  assert.equal(R.erreurEvenement(t), null, "une ancienne tétée sans appréciation reste valable");
  assert.equal(R.totalTetee(t.details), null);
  Object.assign(t.details, { minDroite: 7, qualiteGauche: "bonne", qualiteDroite: null });
  assert.equal(R.erreurEvenement(t), null);
  assert.equal(R.totalTetee(t.details), 17);
  t.details.qualiteDroite = "parfaite"; assert.ok(R.erreurEvenement(t));
});

test("dernier : pour la même minute, le dernier noté, quel que soit l'ordre de la base", () => {
  const a = bib("a", "lea", 1, 90, 90), b = bib("b", "lea", 1, 60, 60);
  a.suivi = Object.assign({}, a.suivi, { creeLe: "2026-01-01T10:00:05+01:00" });
  b.suivi = Object.assign({}, b.suivi, { creeLe: "2026-01-01T10:00:40+01:00" });
  for (const l of [[a, b], [b, a]]) assert.equal(R.dernier(l, "lea", R.estRepas).id, "b");
});

test("bilan sur les dernières heures : passe minuit et coupe le sommeil au bord", () => {
  const H = 3600000, l = [bib("a", "lea", 1, 90, 90), bib("b", "lea", 7, 60, 60), evt("s", "lea", "sommeil", 8, { periode: "sieste" }, { fin: R.versIso(+T - 5 * H) })];
  const b = (h) => R.bilanEntre(l, +T - h * H, +T + 1, T);
  assert.deepEqual([b(6).ml, b(6).biberon, b(6).sommeil], [90, 1, H]);
  assert.deepEqual([b(24).ml, b(24).biberon, b(24).sommeil], [150, 2, 3 * H]);
});

test("tétée : l'ordre des seins demande les deux seins", () => {
  const t = tetee("t", "lea", 1);
  Object.assign(t.details, { seinGauche: true, seinDroit: true, premierSein: "droit" });
  assert.equal(R.erreurEvenement(t), null);
  t.details.seinGauche = false; assert.ok(R.erreurEvenement(t));
  t.details.premierSein = null; assert.equal(R.erreurEvenement(t), null);
});

test("dessin selon l'âge, et photo acceptée seulement en petit JPEG", () => {
  const n = new Date("2026-12-26T12:00:00+01:00");
  assert.deepEqual(["2026-12-26", "2025-12-27", "2025-12-26", "2023-12-27", "2023-12-26", "2027-01-01", null].map((j) => R.trancheAge(j, n)),
    ["nourrisson", "nourrisson", "bambin", "bambin", "petit", null, null]);
  assert.ok(R.photoValide(null) && R.photoValide("data:image/jpeg;base64,AAAA"));
  for (const p of ["https://exemple.org/a.jpg", "data:image/svg+xml;base64,AAAA", "data:image/jpeg;base64,A\"onerror", 3, "data:image/jpeg;base64," + "A".repeat(90000)]) assert.ok(!R.photoValide(p));
});

test("humeurs : contrôle, en cours pendant trois heures, puis fin inconnue", () => {
  const H = 3600000, T = new Date("2026-12-26T12:00:00+01:00");
  const h = (humeur, il, fin) => Object.assign(evt("h" + il, "lea", "humeur", 1, { humeur }), { debut: R.versIso(new Date(+T - il * H)), fin: fin ? R.versIso(new Date(+T - fin * H)) : null });
  assert.equal(R.erreurEvenement(h("pleure", 1), T), null);
  assert.ok(R.erreurEvenement(h("triste", 1), T));
  assert.ok(R.erreurEvenement(h("pleure", 1, 2), T));
  assert.equal(R.finVue(h("pleure", 1), T), +T);
  assert.equal(R.finVue(h("pleure", 4), T), +T - 4 * H, "fin oubliée : pas de durée inventée");
  assert.equal(R.finVue(h("pleure", 4, 3), T), +T - 3 * H);
  assert.equal(R.resumeEnfant([h("pleure", 1)], "lea", T).humeurEnCours.details.humeur, "pleure");
  assert.equal(R.resumeEnfant([h("pleure", 4)], "lea", T).humeurEnCours, null);
  assert.equal(R.bilanJour([h("pleure", 1), h("rit", 2, 1.5)], T, T).pleure, 1);
});

test("habitudes par moment : journée, nuit qui passe minuit, heures changées", () => {
  const T = (h, j = 26) => new Date(`2026-12-${j}T${h}:00+01:00`);
  const ev = (type, de, fin) => Object.assign(evt(type + de, "lea", type, 1, type === "biberon" ? { mlBus: 90, mlProposes: 90 } : {}), { debut: R.versIso(T(de)), fin: fin ? R.versIso(T(fin)) : null });
  const lea = { id: "lea", habitudes: [{ prevoir: "repas", moment: "midi" }, { prevoir: "sommeil", moment: "nuit" }, { apres: "sommeil", prevoir: "couche", moment: "matin" }] };
  const n = (l, t, e = lea) => R.attentes(l, e, t).map((h) => h.prevoir).join();
  assert.equal(n([], T("09:59")), ""); assert.equal(n([], T("10:00")), "repas"); assert.equal(n([], T("14:00")), "");
  assert.equal(n([ev("biberon", "09:30")], T("11:00")), "repas", "noté avant la plage"); assert.equal(n([ev("biberon", "10:30")], T("11:00")), "");
  assert.equal(n([], T("23:00")), "sommeil"); assert.equal(n([], T("03:00", 27)), "sommeil", "la nuit continue après minuit");
  assert.equal(n([ev("sommeil", "20:30")], T("23:00")), "", "dodo commencé avant la nuit");
  assert.equal(n([ev("sommeil", "05:00", "08:00")], T("08:30")), "couche"); assert.equal(n([ev("sommeil", "05:00", "09:30")], T("10:30")), "repas", "hors du matin");
  assert.equal(n([], T("10:30"), Object.assign({}, lea, { plages: { midi: ["11:30", "13:00"] } })), "");
  const j = R.journee([ev("biberon", "12:05")], lea, T("15:00"));
  assert.deepEqual(j.map((m) => [m.moment, m.passe, m.enCours, !!m.prevus[0].note]), [["matin", true, false, false], ["midi", true, false, true], ["nuit", false, false, false]]);
  assert.equal(R.journee([], lea, T("03:00"))[0].moment, "nuit");
  assert.ok(R.plageValide(["21:00", "06:00"]));
  for (const p of [["9:00", "10:00"], ["10:00", "10:00"], ["25:00", "10:00"], ["10:00"], null]) assert.ok(!R.plageValide(p));
});

test("visite médicale : bornes, faute de frappe, et rien d'obligatoire sauf une chose", () => {
  const v = (d, note) => Object.assign(evt("v", "lea", "visite", 1, d), { note: note || "" });
  assert.equal(R.erreurEvenement(v({ poids: 4250, taille: 545 })), null);
  assert.equal(R.erreurEvenement(v({ pointure: 18.5, dents: 0, oeilGauche: "10/10", prochain: "2027-02-01", maison: true })), null);
  assert.equal(R.erreurEvenement(v({}, "tout va bien")), null);
  for (const d of [{}, { poids: 4250000 }, { poids: 4.25 }, { taille: 54 }, { pointure: 18.3 }, { dents: 40 }, { motif: 3 }, { prochain: "demain" }]) assert.ok(R.erreurEvenement(v(d)), JSON.stringify(d));
  assert.ok(R.ecartEtonnant("poids", 4250, 42500) && R.ecartEtonnant("poids", 4250, 425) && !R.ecartEtonnant("poids", 4250, 6100) && !R.ecartEtonnant("poids", 3400, 3150));
  assert.ok(R.ecartEtonnant("taille", 545, 450) && !R.ecartEtonnant("taille", 545, 560));
});

test("moments importants : une première fois ne se propose qu'une fois, le coiffeur revient", () => {
  const e = (id, il, cle, nom) => evt(id, "lea", "etape", il, { cle, nom: nom ?? null });
  const l = [e("a", 5, "coiffeur"), e("b", 2, "coiffeur"), e("c", 3, "mot")];
  assert.ok(l.every((x) => R.erreurEvenement(x) === null));
  assert.ok(R.erreurEvenement(e("d", 1, "autre"))); assert.ok(R.erreurEvenement(e("d", 1, "bac")));
  const o = R.etapesOffertes(l, "lea");
  assert.ok(!o.includes("mot") && o.includes("coiffeur") && o.includes("pas") && o.includes("autre"));
  assert.ok(R.etapesOffertes(l, "tom").includes("mot"));
  assert.deepEqual(l.map((x) => R.premierCoiffeur(l, x)).slice(0, 2), [true, false]);
});

test("propreté : petit pot compté à part, habitudes de couche retirées", () => {
  const T = (h) => new Date(`2026-12-26T${h}:00+01:00`);
  const pot = (urine, selles) => evt("p", "lea", "pot", 1, { urine, selles });
  assert.equal(R.erreurEvenement(pot(false, false)), null); assert.ok(R.erreurEvenement(pot("oui", false)));
  assert.deepEqual([R.logosDe(pot(true, true)), R.logosDe(pot(false, false))], [["pipi", "caca"], ["pot"]]);
  const b = R.bilanEntre([pot(true, false)], 0, Infinity, T("12:00")); assert.deepEqual([b.pot, b.pipi, b.lange], [1, 1, 0]);
  const e = (proprete) => ({ id: "lea", proprete, habitudes: [{ prevoir: "couche", moment: "midi" }, { prevoir: "couche", moment: "nuit" }, { prevoir: "repas", moment: "midi" }] });
  const n = (p, h) => R.attentes([], e(p), T(h)).map((x) => x.prevoir).join();
  assert.deepEqual([null, "pot", "jour", "propre"].map((p) => n(p, "12:00")), ["couche,repas", "couche,repas", "repas", "repas"]);
  assert.deepEqual([n("jour", "23:00"), n("propre", "23:00")], ["couche", ""]);
  assert.deepEqual(R.journee([], e("jour"), T("12:00")).map((m) => m.prevus.length), [1, 1]);
  assert.equal(R.journee([], e("propre"), T("12:00")).length, 1);
});

test("thèmes suivis : un thème ou une partie retirés se cachent, sans toucher aux saisies", () => {
  const ev = (type, details) => ({ type, details });
  assert.ok(R.suivi([], "rot") && R.themeSuivi([], "hygiene"));
  assert.ok(!R.suivi(["theme:repas"], "rot"));
  /* Sans pipi ni caca, il n'y a plus rien à noter dans une couche. */
  assert.ok(!R.themeSuivi(["pipi", "caca"], "couche") && !R.suivi(["pipi", "caca"], "peau"));
  const biberon = ev("biberon", { rot: "oui" }), couche = ev("couche", { urine: true, selles: true });
  assert.ok(!R.evenementSuivi(["biberon"], biberon), "le rot ne fait pas revenir un biberon caché");
  assert.ok(R.evenementSuivi(["pipi"], couche) && !R.evenementSuivi(["theme:couche"], couche));
  /* Le bain noté en loisir (0.34.0) suit maintenant l'hygiène. */
  assert.ok(R.evenementSuivi(["theme:loisir"], ev("loisir", { activite: "bain" })) && !R.evenementSuivi(["theme:hygiene"], ev("loisir", { activite: "bain" })));
  assert.ok(R.evenementSuivi(["bain"], ev("hygiene", { gestes: ["bain", "oreilles"] })));
  for (const type of ["biberon", "allaitement", "couche", "sommeil", "temperature", "medicament", "soin", "visite", "etape", "pot"]) assert.ok(R.evenementSuivi([], ev(type, {})), type);
});

test("hygiène : au moins un geste connu, une seule fois chacun", () => {
  const e = (gestes, minutes = null) => ({ id: "x", enfantId: "lea", type: "hygiene", debut: "2026-12-26T18:00:00+01:00", fin: null, note: "", details: { gestes, minutes } });
  assert.equal(R.erreurEvenement(e(["bain", "genitales"], 15)), null);
  for (const faux of [e([]), e(["bain", "bain"]), e(["pieds"]), e(["bain"], 0), { ...e([]), details: { minutes: null } }]) assert.ok(R.erreurEvenement(faux));
  assert.deepEqual(R.logosDe(e(["bain", "yeux"])), ["bain", "yeux"]);
});

test("droits types : ce que chacun peut faire, et la fin d'une garde", () => {
  const { doc, meta: m } = R.documentVide(T), moi = doc.personnes[0].id, H = 3600000, d = (id, h = 0) => R.droits(doc, id, +T + h * H);
  doc.personnes.push(R.nouvelleResponsable("per_2", 2, m, T));
  assert.equal(d(moi).profil, "admin"); assert.equal(d("per_2").profil, "proche");
  const a = { id: "acc_2", personneId: "per_2", portee: "tout", fratrieIds: [], role: "edition", suivi: R.suiviNeuf(m, T) };
  doc.acces.push(a);
  const lire = (p) => { Object.assign(a, R.accesPour(p, 4, null, T)); assert.equal(R.erreurDocument(doc), null); const x = d("per_2"); return [x.profil, x.admin, x.reglages, x.noter, !!x.jusqua, x.fini]; };
  assert.deepEqual(lire("admin"), ["admin", true, true, true, false, false]);
  assert.deepEqual(lire("permanent"), ["permanent", false, true, true, false, false]);
  assert.deepEqual(lire("proche"), ["proche", false, false, true, false, false]);
  assert.deepEqual(lire("lecture"), ["lecture", false, false, false, false, false]);
  assert.deepEqual(lire("garde"), ["garde", false, false, true, true, false]);
  assert.equal(a.depuis, R.versIso(+T - 6 * H)); assert.equal(d("per_2", 3.9).fini, false); assert.equal(d("per_2", 4).fini, true);
  /* Prolonger pendant la garde ajoute des heures ; après la fin, la vue repart. */
  const plus = R.accesPour("garde", 2, a, +T + H); assert.equal(plus.jusqua, R.versIso(+T + 6 * H)); assert.equal(plus.depuis, a.depuis);
  const neuve = R.accesPour("garde", 2, a, +T + 48 * H); assert.equal(neuve.jusqua, R.versIso(+T + 50 * H)); assert.equal(neuve.depuis, R.versIso(+T + 42 * H));
  a.jusqua = "bientôt"; assert.ok(R.erreurDocument(doc));
  Object.assign(a, R.accesPour("permanent")); doc.personnes[1] = R.reviser(doc.personnes[1], { supprimeLe: R.versIso(T) }, m, T);
  assert.equal(d("per_2").fini, true); assert.equal(d("per_2").reglages, false); assert.equal(d("inconnu").fini, true);
});
