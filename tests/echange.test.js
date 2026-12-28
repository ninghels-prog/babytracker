const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../js/regles.js");
const E = require("../js/echange.js");

const T = +new Date("2026-12-28T12:00:00+01:00"), V = "0.36.0", MIN = 60000, H = 60 * MIN;
const copie = (x) => JSON.parse(JSON.stringify(x));
/* Un téléphone simulé, avec sa propre horloge. */
function telephone(nom, ecartHorloge = 0) {
  const { doc, meta } = R.documentVide(T - 100 * R.JOUR);
  const t = {
    nom, doc, meta, h: (x) => x + ecartHorloge,
    enfant(prenom, plus, le = T - 90 * R.JOUR) {
      const e = Object.assign({ id: R.nouvelId("enf"), fratrieId: t.doc.fratries[0].id, statut: "actif", ordre: 1, prenom, couleur: "bleu", photo: null, dateNaissance: null, datePrevue: null }, plus, { suivi: R.suiviNeuf(t.meta, le) });
      t.doc.enfants.push(e); return e.id;
    },
    note(enfantId, type, details, il_y_a = H, plus) {
      const le = t.h(T - il_y_a);
      const e = Object.assign({ id: R.nouvelId("evt"), enfantId, saisieGroupeeId: null, type, debut: R.versIso(le), fin: null, details, note: "", suivi: R.suiviNeuf(t.meta, le) }, plus);
      t.doc.evenements.push(e); return e.id;
    },
    biberon: (enfantId, ml, il_y_a, plus) => t.note(enfantId, "biberon", { lait: null, mlProposes: ml, mlBus: ml, regurgite: false }, il_y_a, plus),
    evt: (id) => t.doc.evenements.find((e) => e.id === id),
    change(id, ch, quand) { t.doc.evenements = t.doc.evenements.map((e) => e.id === id ? R.reviser(e, ch, t.meta, t.h(quand)) : e); },
    bus(id, ml, quand) { t.change(id, { details: { ...t.evt(id).details, mlBus: ml } }, quand); },
    supprime: (id, quand) => t.change(id, { supprimeLe: R.versIso(quand) }, quand),
    vus: () => R.vivants(t.doc.evenements)
  };
  return t;
}
/* Le vrai trajet : compression, codes dans le désordre, relecture. */
async function transmettre(p) {
  const l = E.lecteur(), codes = E.cadres(await E.serrer(p));
  let etat;
  for (const c of codes.reverse()) etat = l.ajouter(c);
  assert.ok(etat.fini);
  return E.ouvrir(l.octets());
}
async function scanner(de, vers, dernier) {
  const p = await transmettre(E.paquet(de.doc, de.meta, dernier, T, V));
  const r = E.recevoir(vers.doc, vers.meta, p, V);
  const avant = vers.doc; vers.doc = r.doc;
  return { p, r, avant, pareils: E.pareils(vers.doc, p) };
}
/* A montre, B scanne, B montre, A scanne… jusqu'à ce que tout soit pareil. Renvoie le nombre de lectures. */
async function echanger(a, b) {
  let [de, vers] = [a, b], dernier = null;
  for (let n = 1; n <= 4; n++) {
    const x = await scanner(de, vers, dernier);
    if (x.pareils) return n;
    dernier = x.p; [de, vers] = [vers, de];
  }
  throw new Error("Les téléphones ne se mettent pas d'accord");
}
const etat = (t) => { const s = E.resume(t.doc, "2026-12-01"); return s.cases; };
async function famille() {
  const a = telephone("a"), b = telephone("b"), lea = a.enfant("Léa"), tom = a.enfant("Tom");
  await echanger(a, b);
  return { a, b, lea, tom };
}

test("base 45 et codes : toutes les longueurs reviennent à l'identique", () => {
  for (const n of [0, 1, 2, 3, 479, 480, 481, 5000]) {
    const o = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
    assert.deepEqual(E.versOctets(E.versTexte(o)), o);
    const l = E.lecteur(); let e;
    for (const c of E.cadres(o)) { assert.match(c, /^[0-9A-Z $%*+\-./:]+$/); e = l.ajouter(c); }
    assert.ok(e.fini); assert.deepEqual(l.octets(), o);
  }
  assert.equal(E.versTexte(new TextEncoder().encode("AB")), "BB8");
  const l = E.lecteur();
  for (const faux of ["https://exemple.be", "BT1:AB:5:3:00", "BT1:AB:0:1:~~", ""]) assert.equal(l.ajouter(faux), null);
  assert.equal(l.ajouter("BT1:ABC:0:1:BB8").fini, true);
  assert.throws(() => l.octets(), /échoué/);
});

test("un téléphone vide rejoint la famille, avec tout l'historique", async () => {
  const a = telephone("a"), b = telephone("b"), lea = a.enfant("Léa");
  for (let i = 0; i < 200; i++) a.biberon(lea, 100 + i, i * 12 * H);
  assert.equal(E.lien(b.doc, E.paquet(a.doc, a.meta, null, T, V)), "vide");
  assert.equal(await echanger(a, b), 3);
  assert.equal(b.vus().length, 200);
  assert.equal(b.doc.espace.id, a.doc.espace.id);
  assert.equal(b.doc.personnes.length, 1);
  assert.equal(R.erreurDocument(b.doc), null);
  assert.deepEqual(etat(a), etat(b));
});

test("d'ordinaire deux lectures suffisent, et chacun reçoit les saisies de l'autre", async () => {
  const { a, b, lea, tom } = await famille();
  a.biberon(lea, 120, 3 * H); b.note(tom, "couche", { urine: true, selles: false }, 2 * H);
  assert.equal(await echanger(a, b), 2);
  assert.equal(a.vus().length, 2); assert.deepEqual(etat(a), etat(b));
  assert.equal(await echanger(b, a), 1);
});

test("une vieille saisie corrigée ou notée après coup passe aussi", async () => {
  const { a, b, lea } = await famille();
  const id = a.biberon(lea, 120, 80 * R.JOUR);
  await echanger(a, b);
  b.bus(id, 60, T - 10 * R.JOUR);
  await echanger(a, b);
  assert.equal(a.evt(id).details.mlBus, 60);
  assert.equal(a.evt(id).ecartee, undefined);
});

test("la même saisie corrigée des deux côtés : la plus récente gagne partout, l'autre reste lisible", async () => {
  const { a, b, lea } = await famille();
  const id = a.biberon(lea, 120, 5 * H);
  await echanger(a, b);
  /* A corrige deux fois, B une seule mais plus tard : le nombre de corrections ne décide pas. */
  a.bus(id, 100, T - 3 * H); a.bus(id, 90, T - 2 * H); b.bus(id, 70, T - H);
  await echanger(a, b);
  for (const t of [a, b]) { assert.equal(t.evt(id).details.mlBus, 70); assert.equal(t.evt(id).ecartee.details.mlBus, 90); assert.equal(R.erreurDocument(t.doc), null); }
  assert.deepEqual(etat(a), etat(b));
  a.bus(id, 95, T);
  await echanger(b, a);
  assert.equal(b.evt(id).details.mlBus, 95);
  assert.equal(b.evt(id).ecartee, undefined);
});

test("une horloge fausse ne fait pas perdre une correction faite après l'autre", async () => {
  const a = telephone("a"), b = telephone("b", -5 * H), lea = a.enfant("Léa");
  const id = a.biberon(lea, 120, 2 * H);
  await echanger(a, b);
  b.bus(id, 50, T);
  await echanger(a, b);
  assert.equal(a.evt(id).details.mlBus, 50);
  assert.equal(a.evt(id).ecartee, undefined);
});

test("une saisie supprimée ne revient pas, même corrigée en parallèle", async () => {
  const { a, b, lea } = await famille();
  const x = a.biberon(lea, 120, 5 * H), y = a.biberon(lea, 80, 9 * H);
  await echanger(a, b);
  a.supprime(x, T - 3 * H); a.supprime(y, T - 3 * H); b.bus(y, 40, T - H);
  await echanger(b, a);
  for (const t of [a, b]) { assert.equal(t.vus().length, 0); assert.equal(t.evt(y).ecartee.details.mlBus, 40); }
  /* Remise après coup : elle revient partout. */
  a.change(x, { supprimeLe: null }, T);
  await echanger(b, a);
  assert.equal(b.vus().length, 1);
});

test("trois téléphones, échanges dans n'importe quel ordre : tous pareils à la fin", async () => {
  const { a, b, lea } = await famille(), c = telephone("c");
  const id = a.biberon(lea, 120, 5 * H);
  await echanger(a, b); await echanger(a, c);
  a.bus(id, 90, T - 3 * H); b.bus(id, 80, T - 2 * H); c.bus(id, 70, T - H);
  await echanger(a, b); await echanger(b, c); await echanger(c, a); await echanger(a, b);
  assert.deepEqual(etat(a), etat(b)); assert.deepEqual(etat(b), etat(c));
  assert.equal(a.evt(id).details.mlBus, 70);
});

test("le même biberon noté par deux parents est signalé, pas deux biberons du même téléphone", async () => {
  const { a, b, lea, tom } = await famille();
  a.biberon(lea, 120, 60 * MIN); const n = b.biberon(lea, 110, 50 * MIN);
  b.biberon(tom, 110, 50 * MIN); b.biberon(lea, 90, 200 * MIN);
  const { r, avant, p } = await scanner(b, a, null);
  const d = E.doublons(avant, a.doc, r.nouveaux, p.distincts);
  assert.equal(d.length, 1); assert.equal(d[0][1].id, n);
  /* Déjà tranché sur l'autre téléphone : on ne redemande pas. */
  assert.equal(E.doublons(avant, a.doc, r.nouveaux, [E.cleDe(...d[0])]).length, 0);
  /* Même médicament oui, autre médicament non. */
  const med = (t, nom) => t.note(lea, "medicament", { nom, dose: null, unite: null }, 30 * MIN);
  await echanger(a, b);
  med(a, "Doliprane"); med(b, "doliprané"); med(b, "Vitamine D");
  const s = await scanner(b, a, null);
  assert.equal(E.doublons(s.avant, a.doc, s.r.nouveaux, []).length, 1);
});

test("deux suivis nés séparément : même enfant reconnu, saisies réunies, un troisième téléphone suit", async () => {
  const a = telephone("a"), b = telephone("b"), c = telephone("c");
  const la = a.enfant("Léa", {}, T - 90 * R.JOUR), lb = b.enfant("lea ", { dateNaissance: "2026-09-20" }, T - 80 * R.JOUR);
  a.biberon(la, 100, 9 * H); b.biberon(lb, 90, 5 * H);
  b.doc.soins.push({ id: R.nouvelId("soi"), genre: "soin", nom: "Crème", enfantId: lb, prevus: [{ enfantId: lb, fois: 1, dose: null, unite: null }], suivi: R.suiviNeuf(b.meta, T) });
  await echanger(b, c);
  assert.equal(E.lien(b.doc, E.paquet(a.doc, a.meta, null, T, V)), "autre");
  const { p } = await scanner(a, b, null);
  const [paire] = E.memesFiches(b.doc, "enfants", []);
  assert.equal(E.memesFiches(b.doc, "enfants", [E.cleDe(...paire)]).length, 0);
  b.doc = R.reunir(b.doc, "enfants", ...paire, b.meta, T);
  assert.equal(b.doc.enfants.length, 1);
  assert.equal(b.doc.enfants[0].id, la); assert.equal(b.doc.enfants[0].dateNaissance, "2026-09-20");
  await scanner(b, a, p);
  assert.deepEqual(etat(a), etat(b)); assert.equal(a.vus().length, 2);
  /* C ne sait rien de la réunion et continue sur l'ancienne fiche. */
  c.biberon(lb, 70, 2 * H);
  await echanger(c, a); await echanger(a, b);
  for (const t of [a, b, c]) { assert.equal(t.doc.enfants.length, 1); assert.equal(t.vus().filter((e) => e.enfantId === la).length, 3); assert.equal(R.erreurDocument(t.doc), null); }
  assert.deepEqual(etat(a), etat(c));
});

test("deux prénoms identiques avec des dates de naissance différentes ne sont pas réunis", async () => {
  const a = telephone("a"), b = telephone("b");
  a.enfant("Léa", { dateNaissance: "2026-09-20" }); b.enfant("Léa", { dateNaissance: "2025-01-01" });
  await scanner(a, b, null);
  assert.equal(E.memesFiches(b.doc, "enfants", []).length, 0);
});

test("un enfant supprimé définitivement ne revient pas, et l'échange se termine", async () => {
  const { a, b, lea, tom } = await famille();
  a.biberon(lea, 100, 3 * H); a.biberon(tom, 100, 3 * H);
  await echanger(a, b);
  a.doc = R.supprimerEnfant(a.doc, lea, a.meta, T);
  b.biberon(lea, 90, H);
  await echanger(b, a);
  await echanger(a, b);
  assert.equal(a.doc.enfants.length, 1); assert.equal(a.vus().length, 1);
  /* L'autre téléphone garde sa copie : lui aussi doit choisir. */
  assert.equal(b.doc.enfants.length, 2);
  assert.equal((await scanner(a, b, null)).r.supprimesAilleurs[0].id, lea);
});

test("la photo ne passe pas par les codes, mais elle n'est jamais effacée, et un fichier l'apporte", async () => {
  const { a, b, lea } = await famille();
  const photo = "data:image/jpeg;base64,AAAA", fiche = (t) => t.doc.enfants.find((e) => e.id === lea);
  const poser = (t, ch) => { t.doc.enfants = t.doc.enfants.map((e) => e.id === lea ? R.reviser(e, ch, t.meta, T) : e); };
  poser(a, { photo });
  await echanger(a, b);
  assert.equal(fiche(b).photo, null); assert.equal(fiche(b).photoEnAttente, true);
  poser(b, { couleur: "vert", photo: null });
  await echanger(b, a);
  assert.equal(fiche(a).photo, photo); assert.equal(fiche(a).couleur, "vert");
  a.doc.enfants = a.doc.enfants.map((e) => { const n = { ...e }; delete n.photoEnAttente; return n; });
  b.doc = R.fusionner(b.doc, copie(a.doc)).doc;
  assert.equal(fiche(b).photo, photo); assert.equal(fiche(b).photoEnAttente, undefined);
  poser(a, { photo: null });
  await echanger(a, b);
  assert.equal(fiche(b).photo, null);
});

test("version différente, code du même téléphone ou données abîmées : refus, rien ne change", async () => {
  const { a, b, lea } = await famille();
  a.note(lea, "vol-spatial", {}, H);
  const p = E.paquet(a.doc, a.meta, null, T, "0.99.0"), avant = copie(b.doc);
  assert.throws(() => E.recevoir(b.doc, b.meta, p, V), /à jour/);
  assert.throws(() => E.recevoir(a.doc, a.meta, p, V), /vient de ce téléphone/);
  for (const x of [null, {}, { ...p, doc: {} }, { ...p, format: 2 }, { ...p, resume: null }, { ...p, doc: { ...p.doc, enfants: [null] } }]) assert.throws(() => E.recevoir(b.doc, b.meta, x, V));
  assert.deepEqual(b.doc, avant);
});

test("horloges : un écart est signalé, l'attente devant le code non", () => {
  const p = { le: R.versIso(T) };
  assert.equal(E.decalage(p, T + 5 * MIN), 0);
  assert.equal(E.decalage(p, T - 10 * MIN), 10);
  assert.equal(E.decalage(p, T + 120 * MIN), -120);
});

test("taille : une journée de triplés tient en quelques codes", async () => {
  const { a, b, lea, tom } = await famille(), zoe = a.enfant("Zoé");
  await echanger(a, b);
  for (const e of [lea, tom, zoe]) for (let i = 0; i < 20; i++) i % 2 ? a.biberon(e, 90 + i, i * H) : a.note(e, "couche", { urine: true, selles: i % 4 === 0 }, i * H);
  const n = E.cadres(await E.serrer(E.paquet(a.doc, a.meta, null, T, V))).length;
  console.log("codes pour 60 saisies :", n);
  assert.ok(n <= 20, String(n));
});

test("un champ « undefined » n'empêche pas l'échange de se terminer", async () => {
  const { a, b, lea } = await famille(), id = a.biberon(lea, 100, H);
  a.change(id, { repasId: undefined, note: "x" }, T);
  await echanger(a, b);
  assert.equal(await echanger(b, a), 1);
});

/* Des changements au hasard sur trois téléphones, puis des échanges : tous doivent finir pareils, sans ressusciter une saisie. */
test("au hasard : les téléphones finissent toujours d'accord", async () => {
  let g = 7; const hasard = (n) => (g = (g * 1103515245 + 12345) % 2147483648, Math.floor(g / 65536) % n);
  for (let tour = 0; tour < 25; tour++) {
    const { a, b, lea, tom } = await famille(), c = telephone("c", (hasard(5) - 2) * H);
    await echanger(a, c);
    const t = [a, b, c]; let quand = T - 40 * H;
    for (let i = 0; i < 30; i++) {
      const x = t[hasard(3)], l = x.vus(); quand += H;
      const op = hasard(6);
      if (op < 2 || !l.length) x.biberon(hasard(2) ? lea : tom, 50 + hasard(100), T - quand);
      else if (op === 2) x.bus(l[hasard(l.length)].id, hasard(50), quand);
      else if (op === 3) x.supprime(l[hasard(l.length)].id, quand);
      else { const y = t[hasard(3)]; if (y !== x) await echanger(x, y); }
    }
    for (const [x, y] of [[a, b], [b, c], [c, a], [a, b], [b, c]]) await echanger(x, y);
    assert.deepEqual(etat(a), etat(b)); assert.deepEqual(etat(b), etat(c));
    assert.equal(R.erreurDocument(a.doc), null);
  }
});

test("une garde : seulement ses heures, ses saisies sont rendues avant tout effacement, un proche voit tout", async () => {
  const { a, b, lea } = await famille(), g = telephone("g");
  const vieux = a.biberon(lea, 100, 30 * H), recent = a.biberon(lea, 110, 2 * H);
  const p = R.nouvelleResponsable("per_g", 9, a.meta, T); a.doc.personnes.push(p);
  a.doc.acces.push({ id: "acc_g", personneId: "per_g", portee: "tout", fratrieIds: [], ...R.accesPour("garde", 4, null, T), suivi: R.suiviNeuf(a.meta, T) });
  /* Comme l'app : fusion, confirmation, puis allègement. */
  const passer = async (de, vers, dernier, le, invite) => {
    const x = await transmettre(E.paquet(de.doc, de.meta, dernier, le, V, [], invite, { invite: !!invite })), r = E.recevoir(vers.doc, vers.meta, x, V);
    if (x.invite) vers.meta.personneId = x.invite;
    vers.meta = E.confirme(vers.meta, x);
    vers.doc = E.alleger(r.doc, vers.meta, R.droits(r.doc, vers.meta.personneId, le));
    return x;
  };
  let x = await passer(a, g, null, T, "per_g");
  assert.deepEqual(g.doc.evenements.map((e) => e.id), [recent]);
  assert.ok(!x.doc.evenements.some((e) => e.id === vieux));
  const mien = g.biberon(lea, 77, -H);
  assert.deepEqual(E.aRendre(g.doc, g.meta).map((e) => e.id), [mien]);
  /* Même un premier code ordinaire, qui contient deux jours, ne laisse rien de vieux. */
  await passer(a, g, null, T + 2 * H);
  assert.equal(g.evt(vieux), undefined); assert.ok(g.evt(mien));
  assert.equal(E.aRendre(g.doc, g.meta).length, 1);
  /* La garde est finie : elle rend quand même, le parent confirme, et ne lui envoie plus rien. */
  a.biberon(lea, 55, -4 * H);
  x = await passer(g, a, null, T + 5 * H);
  assert.ok(a.evt(mien)); assert.ok(a.evt(vieux)); assert.equal(a.vus().length, 4);
  assert.equal(E.fini(a.doc, a.meta, x, T + 5 * H), false);
  x = await passer(a, g, x, T + 5 * H);
  assert.equal(x.doc.evenements.length, 0);
  assert.equal(E.aRendre(g.doc, g.meta).length, 0);
  assert.equal(E.fini(g.doc, g.meta, x, T + 5 * H), true);
  /* Un parent redonne des heures : les dernières saisies arrivent, les anciennes partent. */
  const i = a.doc.acces.findIndex((y) => y.id === "acc_g");
  a.doc.acces[i] = R.reviser(a.doc.acces[i], R.accesPour("garde", 3, a.doc.acces[i], T + 20 * H), a.meta, T + 20 * H);
  const neuf = a.biberon(lea, 66, -19 * H);
  x = await passer(g, a, null, T + 20 * H); await passer(a, g, x, T + 20 * H);
  assert.deepEqual(g.vus().map((e) => e.id), [neuf]);
  assert.equal(R.droits(g.doc, "per_g", T + 21 * H).fini, false);
  /* L'autre parent a tout, y compris ce que la garde a noté. */
  await echanger(a, b);
  assert.ok(b.evt(mien)); assert.deepEqual(etat(a), etat(b));
});

test("une habitude de la famille passe à l'autre téléphone, une habitude gardée ici n'y va pas", async () => {
  const a = telephone("A"), id = a.enfant("Léa"), b = telephone("B");
  b.doc = copie(a.doc);
  a.meta = { ...a.meta, habitudes: [{ apres: null, prevoir: "loisir", moment: "nuit", enfants: [id] }] };
  a.doc.enfants = a.doc.enfants.map((e) => R.reviser(e, { habitudes: [{ apres: null, prevoir: "repas", moment: "midi" }], plages: { ...R.plagesDe(null), midi: ["11:15", "14:00"] } }, a.meta, T - H));
  const p = await transmettre(E.paquet(a.doc, a.meta, null, T, V));
  assert.ok(!JSON.stringify(p).includes('"loisir"'));
  const recu = E.recevoir(b.doc, b.meta, p, V).doc.enfants.find((e) => e.id === id);
  assert.deepEqual(recu.habitudes, [{ apres: null, prevoir: "repas", moment: "midi" }]);
  assert.equal(R.plagesDe(recu).midi[0], "11:15");
});

test("un seul enfant partagé : l'autre ne se devine pas, et ce qui manque n'est jamais une suppression", async () => {
  const { a, b, lea, tom } = await famille(), g = telephone("g");
  const soin = (id, enfantId, prevus, nom) => ({ id, genre: "medicament", nom, enfantId, prevus, suivi: R.suiviNeuf(a.meta, T) });
  const prevu = (enfantId) => ({ enfantId, fois: 1, dose: null, unite: null });
  a.doc.soins.push(soin("soi_1", null, [prevu(lea), prevu(tom)], "Vitamine D"), soin("soi_2", null, [prevu(tom)], "Remede-de-Tom"), soin("soi_3", tom, [], "Autre-de-Tom"));
  const autre = R.nouvelleResponsable("per_z", 8, a.meta, T); autre.nom = "Zoé-garde-Tom"; a.doc.personnes.push(autre);
  a.doc.acces.push({ id: "acc_z", personneId: "per_z", portee: "tout", fratrieIds: [], ...R.accesPour("garde", 4, null, T), enfantIds: [tom], suivi: R.suiviNeuf(a.meta, T) });
  a.doc.espace.supprimes = [{ enfantId: "enf_parti", le: R.versIso(T) }];
  const bLea = a.biberon(lea, 110, 2 * H), bTom = a.biberon(tom, 120, 2 * H), vieuxLea = a.biberon(lea, 90, 200 * H), vieuxTom = a.biberon(tom, 95, 200 * H);
  a.doc.personnes.push(R.nouvelleResponsable("per_g", 9, a.meta, T));
  a.doc.acces.push({ id: "acc_g", personneId: "per_g", portee: "tout", fratrieIds: [], ...R.accesPour("proche", null, null, T), enfantIds: [lea], suivi: R.suiviNeuf(a.meta, T) });
  const rien = (x) => { const t = JSON.stringify(x); for (const mot of ["Tom", tom, bTom, vieuxTom, "per_z", "Zoé", "enf_parti", "soi_2", "soi_3"]) assert.ok(!t.includes(mot), mot); };
  const passer = async (de, vers, dernier, le, invite) => {
    const x = await transmettre(E.paquet(de.doc, de.meta, dernier, le, V, ["evt_x>" + bTom], invite, { invite: !!invite })), r = E.recevoir(vers.doc, vers.meta, x, V);
    if (x.invite) vers.meta.personneId = x.invite;
    vers.meta = E.confirme(vers.meta, x); vers.doc = E.alleger(r.doc, vers.meta, R.droits(r.doc, vers.meta.personneId, le));
    assert.equal(R.erreurDocument(vers.doc), null);
    return x;
  };
  let x = await passer(a, g, null, T, "per_g"); rien(x); rien(g.doc);
  assert.deepEqual(g.doc.enfants.map((e) => e.prenom), ["Léa"]);
  assert.equal(R.droits(g.doc, "per_g", T).admin, false);
  const mien = g.biberon(lea, 77, -H); g.bus(bLea, 105, T + H);
  x = await passer(g, a, null, T + 2 * H); assert.ok(x.partiel); x = await passer(a, g, x, T + 2 * H); rien(x); rien(g.doc);
  assert.ok(g.evt(vieuxLea), "l'historique complet de Léa arrive"); assert.equal(E.fini(g.doc, g.meta, x, T + 2 * H), true);
  /* Chez le parent : tout est encore là, et les rappels de Tom aussi. */
  assert.ok(a.evt(mien)); assert.equal(a.evt(bLea).details.mlBus, 105); assert.ok(a.evt(bTom)); assert.ok(a.evt(vieuxTom));
  assert.equal(a.doc.enfants.length, 2); assert.equal(a.doc.soins.length, 3); assert.equal(a.doc.soins[0].prevus.length, 2);
  await echanger(a, b); assert.deepEqual(etat(a), etat(b)); assert.equal(b.doc.enfants.length, 2);
  /* On partage aussi Tom, puis on retire Léa : elle disparaît du téléphone, sans trace de suppression, après le retour des saisies. */
  const droits = (ids, le) => { const i = a.doc.acces.findIndex((y) => y.id === "acc_g"); a.doc.acces[i] = R.reviser(a.doc.acces[i], { enfantIds: ids }, a.meta, le); };
  droits([lea, tom], T + 3 * H); x = await passer(g, a, null, T + 3 * H); await passer(a, g, x, T + 3 * H);
  assert.equal(g.doc.enfants.length, 2); assert.ok(g.evt(vieuxTom)); assert.equal(g.doc.soins.find((s) => s.id === "soi_1").prevus.length, 2);
  droits([tom], T + 4 * H); const dernier = g.biberon(lea, 60, -4 * H);
  await passer(a, g, null, T + 5 * H, "per_g"); assert.ok(g.evt(dernier), "pas encore rendue"); assert.equal(g.evt(vieuxLea), undefined);
  x = await passer(g, a, null, T + 6 * H); x = await passer(a, g, x, T + 6 * H);
  assert.deepEqual(g.doc.enfants.map((e) => e.prenom), ["Tom"]); assert.equal(g.doc.espace.supprimes?.some((s) => s.enfantId === lea) || false, false);
  assert.ok(a.evt(dernier)); assert.ok(a.evt(vieuxLea)); assert.equal(a.doc.enfants.length, 2);
  /* Accès retiré : seulement l'état de son accès. */
  a.doc.personnes = a.doc.personnes.map((p) => p.id === "per_g" ? R.reviser(p, { supprimeLe: R.versIso(T + 7 * H) }, a.meta, T + 7 * H) : p);
  x = E.paquet(a.doc, a.meta, x, T + 7 * H, V, [], "per_g"); assert.equal(x.doc.enfants.length + x.doc.evenements.length + x.doc.soins.length, 0); assert.deepEqual(x.doc.personnes.map((p) => p.id), ["per_g"]);
});

test("un fichier de nouveautés : complet sans échange précédent, court ensuite, illisible pour les autres", async () => {
  const { a, b, lea } = await famille(), secret = E.nouveauSecret(), cleB = await E.cleDePersonne(secret, "per_b"), cleC = await E.cleDePersonne(secret, "per_c");
  const vieux = a.biberon(lea, 100, 300 * H), neuf = a.biberon(lea, 110, H);
  let p = E.paquet(a.doc, a.meta, null, T, V, [], "per_b", { contacts: [] });
  const f = await E.sceller(p, cleB, "per_b"); assert.ok(!f.includes("Léa") && !f.includes("biberon")); assert.ok(E.estScelle(JSON.parse(f)));
  const lu = await E.desceller(JSON.parse(f), (id) => id === "per_b" ? cleB : null);
  b.doc = E.recevoir(b.doc, b.meta, lu, V).doc; assert.ok(b.evt(vieux) && b.evt(neuf)); assert.deepEqual(etat(a), etat(b));
  await assert.rejects(E.desceller(JSON.parse(f), () => null), /pas destiné/);
  await assert.rejects(E.desceller(JSON.parse(f), () => cleC), /ne s'ouvre pas/);
  const abime = JSON.parse(f); abime.cle = "per_c"; await assert.rejects(E.desceller(abime, () => cleB), /ne s'ouvre pas/);
  /* B répond en sachant ce que A avait : seules les nouveautés partent, avec la confirmation de ce qui a été lu. */
  const seul = b.biberon(lea, 70, -H); p = E.paquet(b.doc, b.meta, null, T + 2 * H, V, [], "per_a", { contacts: [{ appareilId: lu.appareilId, le: lu.le, resume: lu.resume }] });
  assert.ok(p.doc.evenements.some((e) => e.id === seul)); assert.ok(!p.doc.evenements.some((e) => e.id === vieux));
  assert.equal(E.confirme(a.meta, p).rendu, lu.le);
});
