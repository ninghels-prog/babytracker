/* Règles de calcul de l'app. Aucune dépendance à l'écran ni au stockage :
   ce fichier peut être réutilisé tel quel aux niveaux 2 et 3. */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique();
  else racine.Regles = fabrique();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION_FORMAT = 2;
  const COLLECTIONS = ["fratries", "enfants", "personnes", "acces", "appareils", "soins", "evenements"];
  const COULEURS = ["orange", "bleu", "vert", "violet", "rose", "ocre"];
  const TYPES = ["biberon", "allaitement", "couche", "sommeil", "temperature", "medicament", "soin", "loisir", "humeur", "visite", "etape", "pot", "hygiene"];
  /* Absent : couches. « jour » : propre le jour, couche la nuit. « propre » : plus de suivi des pipis et des cacas, sans rien effacer. */
  const PROPRETES = ["pot", "jour", "propre"];
  const ACTIVITES = ["jeu", "decouverte", "promenade", "histoire", "livre", "bain", "ecran", "autre"];
  /* Une même toilette peut avoir plusieurs gestes. Le bain était une activité de loisir en 0.34.0 : ces saisies restent valables et comptent ici. */
  const HYGIENE = ["bain", "toilette", "cheveux", "visage", "yeux", "nez", "oreilles", "dents", "ongles", "genitales", "nombril", "creme"];
  /* Mesures gardées en nombres entiers : grammes et millimètres. [plus petite valeur, plus grande, message] */
  const MESURES = {
    poids: [300, 150000, "Écris le poids en kilos, par exemple 4,25."],
    taille: [200, 2200, "Écris la taille en centimètres, par exemple 54,5."],
    crane: [150, 700, "Écris le périmètre crânien en centimètres, par exemple 38,5."],
    pointure: [10, 50, "La pointure va de 10 à 50."],
    dents: [0, 32, "Le nombre de dents va de 0 à 32."]
  };
  const TEXTES_VISITE = { oeilGauche: 20, oeilDroit: 20, audition: 100, vaccins: 200, motif: 100 };
  /* Les premières fois. L'ordre n'est pas un calendrier : l'app n'indique aucun âge. « coiffeur » et « autre » peuvent revenir. */
  const ETAPES = ["sourire", "rire", "retourne", "assis", "quatrepattes", "debout", "pas", "mot", "dent", "repas", "nuit", "coiffeur", "baignade", "creche", "autre"];
  /* Ce qu'on observe, sans l'interpréter. */
  const HUMEURS = ["joyeux", "rit", "calme", "calin", "fatigue", "agite", "boude", "pleure"];
  /* Ce qu'on peut choisir de suivre. « principaux » : sans aucun d'eux, le thème n'a plus rien à noter. « suite » : ce qui n'a pas son propre réglage. */
  const THEMES = {
    repas: { principaux: ["tetee", "biberon"], details: ["rot", "marque"] },
    couche: { principaux: ["pipi", "caca"], details: ["peau"], suite: ["lange", "pot"] },
    sommeil: { principaux: ["sommeil"] },
    hygiene: { principaux: HYGIENE },
    loisir: { principaux: ACTIVITES.filter((a) => a !== "bain") },
    humeur: { principaux: HUMEURS },
    soin: { principaux: ["temperature", "medicament", "soin"] },
    grandir: { principaux: ["visite", "etape"] }
  };
  const THEME_DE = {};
  for (const [t, x] of Object.entries(THEMES)) for (const c of [...x.principaux, ...(x.details || []), ...(x.suite || [])]) THEME_DE[c] = t;
  /* « caches » : la liste de ce qu'on ne suit pas, « theme:repas » ou « rot ». Une nouveauté de l'app se voit donc d'abord. */
  const themeSuivi = (caches, theme) => !caches.includes("theme:" + theme) && THEMES[theme].principaux.some((c) => !caches.includes(c));
  const suivi = (caches, cle) => themeSuivi(caches, THEME_DE[cle]) && !caches.includes(cle);
  /* Une saisie se voit si une des choses qu'elle note est suivie. Un repas dépend de son type : le rot seul ne suffit pas. */
  function evenementSuivi(caches, e) {
    const l = logosDe(e);
    return estRepas(e) ? suivi(caches, l[0]) : l.length ? l.some((c) => suivi(caches, c)) : suivi(caches, "lange");
  }
  const HEURE = 3600000;
  const JOUR = 24 * HEURE;

  function nouvelId(prefixe) {
    const octets = crypto.getRandomValues(new Uint8Array(16));
    return prefixe + "-" + Array.from(octets, (o) => o.toString(16).padStart(2, "0")).join("");
  }

  const deux = (n) => String(Math.trunc(Math.abs(n))).padStart(2, "0");

  /* 2026-12-26T03:10:00+01:00 : l'heure locale et son décalage sont conservés. */
  function versIso(date) {
    const d = new Date(date);
    const dec = -d.getTimezoneOffset();
    return d.getFullYear() + "-" + deux(d.getMonth() + 1) + "-" + deux(d.getDate()) +
      "T" + deux(d.getHours()) + ":" + deux(d.getMinutes()) + ":" + deux(d.getSeconds()) +
      (dec < 0 ? "-" : "+") + deux(dec / 60) + ":" + deux(dec % 60);
  }

  /* Rôles prévus par le modèle. Pour l'instant l'app propose « admin » ou « edition ». */
  const ROLES = ["admin", "edition", "lecture"];
  /* Les responsables qui ont l'accès admin. S'il n'en reste aucun, par exemple après une fusion,
     tout le monde l'a : sinon plus personne ne pourrait rendre cet accès. */
  function admins(doc) {
    const ici = doc.personnes.filter((p) => !p.suivi.supprimeLe);
    const oui = ici.filter((p) => doc.acces.some((a) => a.personneId === p.id && a.role === "admin"));
    return oui.length ? oui : ici;
  }

  /* Les droits types. « permanent » : tout, sauf donner des droits. « proche » : tout voir et tout noter, sans les réglages.
     « garde » : les dernières heures seulement, pendant une durée fixée. « lecture » : tout voir, sans noter.
     Un accès sans précision, d'avant 0.37.0, est celui d'un proche. */
  const PROFILS = ["admin", "permanent", "proche", "garde", "lecture"];
  const HEURES_GARDE = 6;
  const profilDe = (a) => a.role === "admin" ? "admin" : a.role === "lecture" ? "lecture" : a.jusqua ? "garde" : a.reglages ? "permanent" : "proche";
  /* Ce qu'il faut écrire dans « acces ». Prolonger une garde en cours garde son début ; après la fin, la vue repart des dernières heures. */
  function accesPour(profil, heures, actuel, maintenant) {
    const suite = actuel && actuel.jusqua && Date.parse(actuel.jusqua) > +maintenant;
    return Object.assign({ role: { admin: "admin", lecture: "lecture" }[profil] || "edition", reglages: profil === "permanent", jusqua: null, depuis: null },
      profil === "garde" && { jusqua: versIso((suite ? Date.parse(actuel.jusqua) : +maintenant) + heures * HEURE), depuis: suite && actuel.depuis || versIso(+maintenant - HEURES_GARDE * HEURE) });
  }
  /* « fini » : la durée est écoulée, ou la personne a été retirée. « enfants » : les seuls enfants partagés avec elle, ou null pour tous.
     « limite » : son téléphone n'a qu'une partie du suivi. Ce qui lui manque n'est jamais une suppression. */
  function droits(doc, personneId, maintenant) {
    const p = doc.personnes.find((x) => x.id === personneId);
    const a = doc.acces.filter((x) => x.personneId === personneId).sort((x, y) => PROFILS.indexOf(profilDe(x)) - PROFILS.indexOf(profilDe(y)))[0];
    const la = p && !p.suivi.supprimeLe;
    const profil = la && admins(doc).some((x) => x.id === personneId) ? "admin" : a ? profilDe(a) : "proche";
    const jusqua = profil === "garde" ? a.jusqua : null;
    const enfants = a && Array.isArray(a.enfantIds) && !["admin", "permanent"].includes(profil) ? a.enfantIds : null;
    return { enfants, limite: !!enfants || profil === "garde" && !!a.depuis, profil, admin: la && profil === "admin" || false, reglages: la && ["admin", "permanent"].includes(profil) || false, noter: profil !== "lecture", jusqua, depuis: profil === "garde" ? a.depuis || null : null,
      retire: !la, fini: !la || !!jusqua && Date.parse(jusqua) <= +maintenant };
  }

  /* Une personne responsable. « allaite » : vrai, faux ou null (non précisé), au choix de chacun.
     « qualite » : un mot libre (« Mamy », « Babysitter »…) ou null. Il s'affiche, et ne change rien d'autre. */
  function nouvelleResponsable(id, numero, meta, maintenant) {
    return { id, nom: "Responsable " + numero, compteId: null, qualite: null, allaite: null, suivi: suiviNeuf(meta, maintenant) };
  }

  function documentVide(maintenant) {
    const personneId = nouvelId("per");
    const appareilId = nouvelId("app");
    const fratrieId = nouvelId("fra");
    return {
      doc: {
        versionFormat: VERSION_FORMAT,
        espace: { id: nouvelId("esp"), nom: "Ma famille", type: "famille", niveau: 1, creeLe: versIso(maintenant) },
        fratries: [{ id: fratrieId, nom: "Mes enfants" }],
        enfants: [],
        personnes: [nouvelleResponsable(personneId, 1, { personneId, appareilId }, maintenant)],
        acces: [{ id: nouvelId("acc"), personneId, role: "admin", portee: "tout", fratrieIds: [] }],
        appareils: [{ id: appareilId, nom: "Cet appareil" }],
        soins: [],
        evenements: []
      },
      meta: { personneId, appareilId, derniereSauvegarde: null }
    };
  }

  /* Met au format actuel les données d'une version précédente.
     Format 2 : liste de soins, et responsables nommés avec un suivi. */
  function migrer(doc) {
    if (!doc || doc.versionFormat !== 1) return doc;
    const date = (doc.espace && doc.espace.creeLe) || "2026-01-01T00:00:00+01:00";
    const personnes = !Array.isArray(doc.personnes) ? doc.personnes : doc.personnes.map((p, i) => p && Object.assign({ allaite: null }, p, {
      nom: !p.nom || p.nom === "Parent" ? "Responsable " + (i + 1) : p.nom,
      suivi: p.suivi || { auteurId: p.id, appareilId: null, revision: 1, creeLe: date, modifieLe: date, supprimeLe: null }
    }));
    return Object.assign({}, doc, { versionFormat: 2, soins: doc.soins || [], personnes });
  }

  /* « Doliprané » et « doliprane  » désignent le même produit. */
  const cleNom = (nom) => nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

  const memeSoin = (a, b) => a.genre === b.genre && cleNom(a.nom) === cleNom(b.nom);

  /* Soins et médicaments de la liste valables pour un enfant : les siens et ceux de tous. */
  function soinsPour(liste, enfantId) {
    return liste.filter((m) => !m.suivi.supprimeLe && (m.enfantId === null || m.enfantId === enfantId))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
      .filter((m, i, l) => l.findIndex((x) => memeSoin(x, m)) === i);
  }
  /* Soins prévus chaque jour pour un enfant, avec les saisies du jour qui y répondent.
     Un soin prévu sans saisie est « non noté » : l'app ne sait pas s'il a été fait. */
  function soinsPrevus(liste, evenements, enfantId, maintenant) {
    const de = +decalerJour(maintenant, 0), a = +decalerJour(maintenant, 1);
    return liste.filter((s) => !s.suivi.supprimeLe && (s.enfantId === null || s.enfantId === enfantId))
      .map((soin) => ({ soin, prevu: (soin.prevus || []).find((p) => p.enfantId === enfantId) })).filter((x) => x.prevu)
      .map((x) => Object.assign(x, { notes: evenements.filter((e) => !e.suivi.supprimeLe && e.enfantId === enfantId && e.type === x.soin.genre &&
        cleNom(e.details.nom) === cleNom(x.soin.nom) && debut(e) >= de && debut(e) < a).sort((m, n) => debut(m) - debut(n)) }))
      .sort((x, y) => x.soin.nom.localeCompare(y.soin.nom, "fr"));
  }
  function erreurPrevu(p) {
    if (!p || typeof p.enfantId !== "string") return "Le soin prévu n'est pas valable.";
    if (p.fois !== null && !entier(p.fois, 1, 24)) return "Le nombre de fois par jour va de 1 à 24.";
    return erreurDose(p);
  }

  /* Tranche d'âge des conseils sur les écrans : 0 = avant 2 ans, 2 = de 2 à 4 ans, 5 = 5 ans et plus,
     null = âge inconnu. L'âge part de la naissance, même pour un bébé né avant terme : les pages
     consultées ne parlent pas d'âge corrigé. */
  function trancheEcran(dateNaissance, maintenant) {
    if (!dateNaissance) return null;
    const [a, m, j] = dateNaissance.split("-").map(Number), n = new Date(maintenant);
    const ans = n.getFullYear() - a - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < j) ? 1 : 0);
    return ans < 2 ? 0 : ans < 5 ? 2 : 5;
  }

  /* Un repas mixte (tétée et complément, ou deux biberons) est fait de plusieurs événements
     qui partagent « repasId », rangés par « rangRepas ». Chacun garde ainsi sa quantité et son lait. */
  function repasEntier(evenements, repas) {
    if (!repas.repasId) return [repas];
    return vivants(evenements).filter((e) => e.enfantId === repas.enfantId && e.repasId === repas.repasId && estRepas(e))
      .sort((a, b) => (a.rangRepas || 0) - (b.rangRepas || 0) || (a.id < b.id ? -1 : 1));
  }
  /* Marques de lait en poudre d'un seul enfant : une entrée par changement, datée du premier
     biberon noté avec cette marque. Tout vient des saisies, donc une correction met les dates à jour. */
  const luMarques = new WeakMap();
  const memeMarque = (a, b) => a.trim().toLocaleLowerCase("fr") === b.trim().toLocaleLowerCase("fr");
  function changementsLait(evenements) {
    if (luMarques.has(evenements)) return luMarques.get(evenements);
    const r = [];
    const liste = evenements.filter((e) => !e.suivi.supprimeLe && e.type === "biberon" && e.details.lait === "artificiel" && e.details.marque)
      .sort((a, b) => debut(a) - debut(b) || (a.rangRepas || 0) - (b.rangRepas || 0) || (a.id < b.id ? -1 : 1));
    for (const e of liste) {
      const avant = r.length ? r[r.length - 1].marque : null;
      if (avant === null || !memeMarque(avant, e.details.marque)) r.push({ id: e.id, marque: e.details.marque, depuis: e.debut, avant });
    }
    luMarques.set(evenements, r);
    return r;
  }

  /* Moments de la journée. Les parents changent les heures ; une plage peut passer minuit. */
  const MOMENTS = ["matin", "midi", "apresmidi", "soiree", "nuit"];
  const PLAGES = { matin: ["06:00", "10:00"], midi: ["10:00", "14:00"], apresmidi: ["14:00", "18:00"], soiree: ["18:00", "21:00"], nuit: ["21:00", "06:00"] };
  const plagesDe = (enfant) => Object.assign({}, PLAGES, enfant && enfant.plages);
  const plageValide = (p) => Array.isArray(p) && p.length === 2 && p.every((h) => typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h)) && p[0] !== p[1];
  const plagesValides = (p) => p === undefined || p === null || typeof p === "object" && !Array.isArray(p) && Object.keys(p).every((m) => MOMENTS.includes(m) && plageValide(p[m]));
  /* La plage qui commence le jour donné. */
  function plageDuJour([de, a], jour) {
    const d = new Date(jour), a0 = (h, n) => +new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, +h.slice(0, 2), +h.slice(3));
    return { de: a0(de, 0), a: a0(a, a <= de ? 1 : 0) };
  }
  /* La plage en cours, commencée aujourd'hui ou hier, sinon null. */
  const plageEnCours = (plage, maintenant) => [0, -1].map((n) => plageDuJour(plage, decalerJour(maintenant, n))).find((p) => p.de <= +maintenant && +maintenant < p.a) || null;
  const estLaNuit = (enfant, maintenant) => !!plageEnCours(plagesDe(enfant).nuit, maintenant);
  const estGenre = (genre) => (e) => genre === "repas" ? estRepas(e) : genre === "couche" ? e.type === "couche" || e.type === "pot" : e.type === genre;
  /* Première saisie d'un genre qui touche la plage. Un dodo commencé avant compte aussi. */
  const noteDans = (evenements, enfantId, genre, p, maintenant) => vivants(evenements).filter((e) => e.enfantId === enfantId && estGenre(genre)(e) && debut(e) < p.a && debut(e) <= +maintenant &&
    (debut(e) >= p.de || genre === "sommeil" && finVue(e, maintenant) > p.de)).sort((x, y) => debut(x) - debut(y))[0] || null;

  /* Les habitudes qui ont encore un sens : rien sur les couches pour un enfant propre, ni le jour s'il est propre le jour. */
  const habitudesUtiles = (enfant, laNuit) => (enfant.habitudes || []).filter((h) => (h.prevoir !== "couche" && h.apres !== "couche") || !["jour", "propre"].includes(enfant.proprete) || enfant.proprete === "jour" && laNuit(h));
  /* La journée organisée par les habitudes à heure fixe : chaque moment, ce qui y est prévu et ce qui est noté. */
  function journee(evenements, enfant, maintenant) {
    const plages = plagesDe(enfant);
    return MOMENTS.map((moment) => {
      const enCours = plageEnCours(plages[moment], maintenant), p = enCours || plageDuJour(plages[moment], maintenant);
      return { moment, de: p.de, a: p.a, enCours: !!enCours, passe: p.a <= +maintenant,
        prevus: habitudesUtiles(enfant, (h) => h.moment === "nuit").filter((h) => h.moment === moment).map((h) => ({ habitude: h, note: noteDans(evenements, enfant.id, h.prevoir, p, maintenant) })) };
    }).filter((m) => m.prevus.length).sort((x, y) => x.de - y.de);
  }

  /* Habitudes choisies par les parents : « après X, prévoir Y », « prévoir Y à tel moment », ou les deux. L'app rappelle, elle ne conseille pas.
     Une habitude attend dès que X est fini, jusqu'à ce que Y soit noté, ou pendant trois heures au plus. */
  const HABITUDES = ["repas", "sommeil", "couche", "hygiene", "loisir"];
  const DELAI_HABITUDE = 3 * HEURE;
  const habitudeValide = (h) => !!h && HABITUDES.includes(h.prevoir) && (!h.apres || HABITUDES.includes(h.apres) && h.apres !== h.prevoir) && (!h.moment || MOMENTS.includes(h.moment)) && !!(h.apres || h.moment);
  const memeHabitude = (a, b) => (a.apres || null) === (b.apres || null) && a.prevoir === b.prevoir && (a.moment || null) === (b.moment || null);
  function attentes(evenements, enfant, maintenant) {
    const est = (genre) => (e) => estGenre(genre)(e) && debut(e) <= +maintenant;
    const plages = plagesDe(enfant);
    return habitudesUtiles(enfant, () => estLaNuit(enfant, maintenant)).filter((h) => {
      const p = h.moment && plageEnCours(plages[h.moment], maintenant);
      if (h.moment && !p) return false;
      if (!h.apres) return !noteDans(evenements, enfant.id, h.prevoir, p, maintenant);
      const x = dernier(evenements, enfant.id, est(h.apres));
      if (!x || x.type === "sommeil" && !x.fin) return false;
      const fini = x.fin ? Date.parse(x.fin) : debut(x) + (x.type === "loisir" || x.type === "hygiene" ? x.details.minutes || 0 : 0) * 60000;
      if (+maintenant < fini || +maintenant >= fini + DELAI_HABITUDE) return false;
      const y = dernier(evenements, enfant.id, est(h.prevoir));
      return !y || debut(y) < debut(x) && !(y.type === "sommeil" && !y.fin);
    });
  }

  const rotProposable = (parties, maintenant) => parties.every((e) => e.details.rot !== "oui") && parties.some((e) => peutNoterRot(e, maintenant));

  const derniereFois = (evenements, enfantId, genre, nom) => dernier(evenements, enfantId, (e) => e.type === genre && cleNom(e.details.nom) === cleNom(nom));

  function suiviNeuf(meta, maintenant) {
    return { auteurId: meta.personneId, appareilId: meta.appareilId, revision: 1, creeLe: versIso(maintenant), modifieLe: versIso(maintenant), supprimeLe: null };
  }

  /* Combien de fois chaque appareil a changé l'objet. C'est ce qui distingue « modifié après » de « modifié en parallèle »,
     sans se fier à l'heure des téléphones. Avant 0.36.0 ce compte n'existait pas : la révision vaut alors pour un appareil inconnu. */
  const comptes = (o) => o.suivi.versions || { "": o.suivi.revision };

  /* Nouvelle version d'un objet : la révision augmente toujours, même pour une annulation. */
  function reviser(actuel, changements, meta, maintenant) {
    const suivi = Object.assign({}, actuel.suivi, {
      auteurId: meta.personneId, appareilId: meta.appareilId,
      revision: actuel.suivi.revision + 1, modifieLe: versIso(maintenant),
      versions: Object.assign({}, comptes(actuel), { [meta.appareilId]: (comptes(actuel)[meta.appareilId] || 0) + 1 })
    });
    if ("supprimeLe" in changements) suivi.supprimeLe = changements.supprimeLe;
    const suite = Object.assign({}, actuel, changements, { suivi });
    delete suite.supprimeLe;
    /* Corriger une saisie règle la différence qu'un échange avait laissée. */
    delete suite.ecartee;
    if ("photo" in changements && changements.photo !== actuel.photo) delete suite.photoEnAttente;
    return suite;
  }

  /* Ordre d'affichage fixe : celui de l'ajout. Le stockage ne garantit aucun ordre.
     Les fiches de la 0.1.0 n'ont pas de champ « ordre » : elles passent d'abord, par prénom. */
  function trierEnfants(enfants) {
    return enfants.slice().sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.prenom.localeCompare(b.prenom, "fr") || (a.id < b.id ? -1 : 1));
  }

  const estRepas = (e) => e.type === "biberon" || e.type === "allaitement";
  const vivants = (evenements) => evenements.filter((e) => !e.suivi.supprimeLe);
  const debut = (e) => Date.parse(e.debut);

  function mlBus(prepare, reste) { return prepare - reste; }

  /* Du plus récent au plus ancien. Pour la même minute, le dernier noté passe devant : la base rend les saisies dans un ordre au hasard. */
  const plusRecent = (a, b) => debut(b) - debut(a) || Date.parse(b.suivi.creeLe) - Date.parse(a.suivi.creeLe) || (a.rangRepas || 0) - (b.rangRepas || 0);
  function dernier(evenements, enfantId, filtre) {
    let trouve = null;
    for (const e of evenements) {
      if (e.enfantId !== enfantId || e.suivi.supprimeLe || !filtre(e)) continue;
      if (!trouve || plusRecent(e, trouve) < 0) trouve = e;
    }
    return trouve;
  }

  /* Seuls les millilitres bus s'additionnent. Les tétées sont comptées à part. */
  function consommation(evenements) {
    const r = { ml: 0, biberons: 0, tetees: 0 };
    for (const e of evenements) {
      if (e.suivi.supprimeLe) continue;
      if (e.type === "biberon") { r.ml += e.details.mlBus; r.biberons++; }
      if (e.type === "allaitement") r.tetees++;
    }
    return r;
  }

  /* Une humeur sans fin est en cours pendant trois heures. Ensuite, on considère que sa fin a été oubliée : on n'invente pas de durée. */
  const DELAI_HUMEUR = 3 * HEURE;
  const humeurEnCours = (e, maintenant) => e.type === "humeur" && !e.fin && debut(e) <= +maintenant && +maintenant - debut(e) < DELAI_HUMEUR;
  /* Fin à dessiner. Sans durée connue, c'est le début. */
  const finVue = (e, maintenant) => e.fin ? Date.parse(e.fin) : e.type === "sommeil" || humeurEnCours(e, maintenant) ? +maintenant : debut(e);

  function resumeEnfant(evenements, enfantId, maintenant) {
    const t = +maintenant;
    const siens = vivants(evenements).filter((e) => e.enfantId === enfantId);
    return {
      repas: dernier(siens, enfantId, estRepas),
      couche: dernier(siens, enfantId, (e) => e.type === "couche"),
      sommeilEnCours: dernier(siens, enfantId, (e) => e.type === "sommeil" && !e.fin),
      temperature: dernier(siens, enfantId, (e) => e.type === "temperature"),
      medicament: dernier(siens, enfantId, (e) => e.type === "medicament"),
      soin: dernier(siens, enfantId, (e) => e.type === "soin"),
      sommeil: dernier(siens, enfantId, (e) => e.type === "sommeil" && !!e.fin),
      humeurEnCours: dernier(siens, enfantId, (e) => humeurEnCours(e, maintenant)),
      total24h: consommation(siens.filter((e) => debut(e) > t - JOUR && debut(e) <= t))
    };
  }

  /* Jour local suivant ou précédent. Passe par le calendrier : un jour de changement d'heure dure 23 ou 25 h. */
  function decalerJour(date, n) {
    const d = new Date(date);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  /* Durée couverte par des sommeils entre deux instants. Des sommeils qui se chevauchent ne comptent qu'une fois. */
  function dureeSommeil(evenements, de, a, maintenant) {
    const plages = evenements.filter((e) => e.type === "sommeil" && !e.suivi.supprimeLe)
      .map((e) => [Math.max(+de, debut(e)), Math.min(+a, e.fin ? Date.parse(e.fin) : +maintenant)])
      .filter(([x, y]) => y > x).sort((x, y) => x[0] - y[0]);
    let total = 0, fin = -Infinity;
    for (const [x, y] of plages) {
      if (y > fin) total += y - Math.max(x, fin);
      fin = Math.max(fin, y);
    }
    return total;
  }

  /* Les valeurs notées d'une mesure, de la plus récente à la plus ancienne. */
  const historiqueMesure = (evenements, enfantId, cle) => vivants(evenements).filter((e) => e.enfantId === enfantId && e.type === "visite" && ![undefined, null].includes(e.details[cle])).sort(plusRecent);
  /* Un écart qui fait penser à une faute de frappe. Ce n'est pas un avis sur la croissance. */
  function ecartEtonnant(cle, avant, apres) {
    if (cle === "poids") return apres < avant * 0.75 || apres > avant * 2;
    if (cle === "taille" || cle === "crane") return apres < avant - 30 || apres > avant * 1.4;
    return false;
  }
  const etapesDe = (evenements, enfantId) => vivants(evenements).filter((e) => e.enfantId === enfantId && e.type === "etape").sort(plusRecent);
  /* Une première fois déjà notée n'est plus proposée. */
  const etapesOffertes = (evenements, enfantId) => { const deja = etapesDe(evenements, enfantId).map((e) => e.details.cle); return ETAPES.filter((c) => c === "coiffeur" || c === "autre" || !deja.includes(c)); };
  const premierCoiffeur = (evenements, e) => { const l = etapesDe(evenements, e.enfantId).filter((x) => x.details.cle === "coiffeur"); return !l.length || l[l.length - 1].id === e.id; };

  /* Ce qu'un événement montre sous forme de logos. */
  function logosDe(e) {
    const d = e.details;
    if (["sommeil", "temperature", "medicament", "soin", "visite", "etape"].includes(e.type)) return [e.type];
    if (e.type === "loisir") return [d.activite];
    if (e.type === "humeur") return [d.humeur];
    if (e.type === "hygiene") return d.gestes;
    if (e.type === "pot") return d.urine || d.selles ? [d.urine && "pipi", d.selles && "caca"].filter(Boolean) : ["pot"];
    if (e.type === "couche") return [d.urine && "pipi", d.selles && "caca", (d.posterieurRougeur > 0 || d.posterieurBoutons > 0) && "peau"].filter(Boolean);
    return [e.type === "biberon" ? "biberon" : "tetee", d.rot === "oui" && "rot"].filter(Boolean);
  }

  /* Nombre de chaque chose pour un jour. Le sommeil est une durée, coupée à minuit. */
  const bilanJour = (evenements, jour, maintenant) => bilanEntre(evenements, decalerJour(jour, 0), decalerJour(jour, 1), maintenant);
  function bilanEntre(evenements, de, a, maintenant) {
    const r = { biberon: 0, tetee: 0, lange: 0, pipi: 0, caca: 0, peau: 0, rot: 0, temperature: 0, medicament: 0, soin: 0, visite: 0, etape: 0, pot: 0, tempMax: null, ml: 0, sommeil: dureeSommeil(evenements, de, a, maintenant) };
    r.marque = changementsLait(evenements).filter((c) => Date.parse(c.depuis) >= +de && Date.parse(c.depuis) < +a).length;
    for (const k of [...ACTIVITES, ...HYGIENE, ...HUMEURS]) r[k] = 0;
    for (const e of evenements) {
      if (e.suivi.supprimeLe || e.type === "sommeil" || debut(e) < +de || debut(e) >= +a) continue;
      for (const l of logosDe(e)) if (l !== "pot") r[l]++;
      if (e.type === "pot") r.pot++;
      if (e.type === "couche") r.lange++;
      if (e.type === "temperature") r.tempMax = Math.max(r.tempMax ?? 0, e.details.valeur);
      if (e.type === "biberon") r.ml += e.details.mlBus;
    }
    return r;
  }

  /* Le rot se propose pendant 15 minutes après le repas. L'heure de fin n'étant pas demandée,
     on prend l'enregistrement du repas, sauf s'il a été noté plus d'une heure après coup :
     alors l'heure du repas, plus la durée de la tétée si elle est connue. */
  const DELAI_ROT = 15 * 60000;
  function peutNoterRot(repas, maintenant) {
    if (repas.details.rot === "oui") return false;
    const d = repas.details;
    let fin = debut(repas) + (repas.type === "allaitement" ? (d.minGauche || 0) + (d.minDroite || 0) : 0) * 60000;
    const cree = Date.parse(repas.suivi.creeLe);
    if (cree > fin && cree - debut(repas) <= HEURE) fin = cree;
    return +maintenant < fin + DELAI_ROT;
  }

  function duree(ms) {
    const min = Math.max(0, Math.floor(ms / 60000));
    if (min < 1) return "< 1 min";
    if (min < 60) return min + " min";
    const h = Math.floor(min / 60);
    if (h < 48) return min % 60 ? h + " h " + deux(min % 60) : h + " h";
    return Math.floor(h / 24) + " jours";
  }

  /* Étendue du biberon à l'écran, selon l'âge (corrigé si l'enfant est né avant terme).
     Ce sont des tailles de biberon, pas des quantités conseillées.
     L'échelle s'agrandit si la quantité notée la dépasse. */
  const ECHELLES = [
    { max: 120, pas: 5, trait: 20 },
    { max: 240, pas: 10, trait: 40 },
    { max: 330, pas: 10, trait: 60 },
    { max: 500, pas: 10, trait: 100 }
  ];
  function echelleBiberon(enfant, maintenant, quantite) {
    const depart = enfant.datePrevue && (!enfant.dateNaissance || enfant.datePrevue > enfant.dateNaissance) ? enfant.datePrevue : enfant.dateNaissance;
    let i = 1;
    if (depart) {
      const jours = (+new Date(maintenant) - Date.parse(depart)) / JOUR;
      i = jours < 30 ? 0 : jours < 183 ? 1 : 2;
    }
    while (i < ECHELLES.length - 1 && quantite > ECHELLES[i].max) i++;
    return ECHELLES[i];
  }

  /* Ce que la saisie propose d'abord. Le réglage de l'enfant passe avant celui de la personne
     qui utilise l'appareil,
     puis vient le dernier repas noté. Ce ne sont que des propositions. */
  /* Type de repas fixé par un réglage, sinon null : rien n'est alors choisi d'avance. */
  const repasRegle = (enfant, allaite) => enfant.allaite === false || allaite === false ? "biberon" : allaite === true ? "allaitement" : null;
  function repasPropose(enfant, allaite, dernierRepas, dernierBiberon) {
    let type = dernierRepas ? dernierRepas.type : "biberon";
    if (enfant.allaite === false) type = "biberon";
    else if (allaite === true) type = "allaitement";
    else if (allaite === false) type = "biberon";
    let lait = (dernierBiberon && dernierBiberon.details.lait) || "maternel";
    if (enfant.allaite === true) lait = "maternel";
    if (enfant.allaite === false) lait = "artificiel";
    if (enfant.laitDefaut) lait = enfant.laitDefaut;
    return { type, lait };
  }

  const entier = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const dateValide = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) && !Number.isNaN(Date.parse(v));
  const jourValide = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v));

  function erreurDose(d) {
    if (d.dose !== null && !(typeof d.dose === "number" && d.dose > 0 && d.dose <= 10000)) return "La dose n'est pas valable. Laisse le champ vide si tu ne veux pas la noter.";
    if (d.unite !== null && (typeof d.unite !== "string" || d.unite.length > 20)) return "L'unité n'est pas valable.";
    if (d.dose !== null && !d.unite) return "Choisis l'unité de la dose.";
    return null;
  }

  /* Renvoie un message en français si l'événement est refusé, sinon null. */
  function erreurEvenement(e, maintenant) {
    if (!TYPES.includes(e.type)) return "Type d'événement inconnu.";
    if (!dateValide(e.debut)) return "Indique une date et une heure.";
    if (maintenant && debut(e) > +maintenant + 60000) return "L'heure est dans le futur.";
    if (e.fin !== null && !dateValide(e.fin)) return "L'heure de fin n'est pas valable.";
    if (e.fin && Date.parse(e.fin) <= debut(e)) return "La fin doit être après le début.";
    if (e.fin && maintenant && Date.parse(e.fin) > +maintenant + 60000) return "L'heure de fin est dans le futur.";
    if (typeof e.note !== "string") return "La note n'est pas valable.";
    if (e.repasId !== undefined && (typeof e.repasId !== "string" || !Number.isInteger(e.rangRepas) || !estRepas(e))) return "Le lien entre les parties du repas n'est pas valable.";
    const d = e.details;
    if (!d || typeof d !== "object") return "Le détail est manquant.";
    if (e.type === "biberon") {
      if (!entier(d.mlProposes, 1, 500)) return "Indique la quantité préparée (1 à 500 ml).";
      if (!entier(d.mlBus, 0, d.mlProposes)) return "Le reste doit être entre 0 et la quantité préparée.";
      if (d.marque !== undefined && d.marque !== null && (typeof d.marque !== "string" || !d.marque.trim() || d.marque.length > 60)) return "La marque du lait n'est pas valable.";
    }
    if (e.type === "allaitement") {
      if (![undefined, true, false].includes(d.seinGauche) || ![undefined, true, false].includes(d.seinDroit)) return "Le sein choisi n'est pas valable.";
      if ([d.qualiteGauche, d.qualiteDroite].some((q) => q !== undefined && q !== null && !QUALITES.includes(q))) return "L'appréciation de la tétée n'est pas valable.";
      if (![undefined, null, "gauche", "droit"].includes(d.premierSein) || (d.premierSein && !(d.seinGauche && d.seinDroit))) return "L'ordre des seins n'est pas valable.";
      for (const m of [d.minGauche, d.minDroite]) {
        if (m !== null && !entier(m, 0, 180)) return "La durée d'une tétée va de 0 à 180 minutes par côté.";
      }
    }
    if (e.type === "temperature" && !(typeof d.valeur === "number" && d.valeur >= 30 && d.valeur <= 45)) return "Indique une température entre 30 et 45 °C.";
    if ((e.type === "medicament" || e.type === "soin") && (typeof d.nom !== "string" || !d.nom.trim() || d.nom.length > 60)) return "Indique le nom du soin ou du médicament.";
    if (e.type === "medicament") {
      const erreur = erreurDose(d);
      if (erreur) return erreur;
    }
    if (e.type === "pot" && (typeof d.urine !== "boolean" || typeof d.selles !== "boolean")) return "Le petit pot n'est pas valable.";
    if (e.type === "visite") {
      const vide = (v) => v === undefined || v === null;
      for (const [c, [min, max, message]] of Object.entries(MESURES)) if (!vide(d[c]) && !(c === "pointure" ? typeof d[c] === "number" && Number.isInteger(d[c] * 2) && d[c] >= min && d[c] <= max : entier(d[c], min, max))) return message;
      for (const [c, long] of Object.entries(TEXTES_VISITE)) if (!vide(d[c]) && (typeof d[c] !== "string" || !d[c].trim() || d[c].length > long)) return "Un texte de la visite n'est pas valable.";
      if (!vide(d.prochain) && !jourValide(d.prochain)) return "La date du prochain rendez-vous n'est pas valable.";
      if (![undefined, null, true, false].includes(d.maison)) return "Le lieu de la mesure n'est pas valable.";
      if (!e.note && [...Object.keys(MESURES), ...Object.keys(TEXTES_VISITE), "prochain"].every((c) => vide(d[c]))) return "Note au moins une chose : un poids, une taille, un motif…";
    }
    if (e.type === "etape") {
      if (!ETAPES.includes(d.cle)) return "Choisis un moment.";
      if (d.cle === "autre" ? typeof d.nom !== "string" || !d.nom.trim() || d.nom.length > 60 : d.nom !== null) return "Écris le nom de ce moment.";
    }
    if (e.type === "humeur" && !HUMEURS.includes(d.humeur)) return "Choisis une humeur.";
    if (e.type === "hygiene") {
      if (!Array.isArray(d.gestes) || !d.gestes.length || new Set(d.gestes).size !== d.gestes.length || d.gestes.some((x) => !HYGIENE.includes(x))) return "Choisis au moins une chose.";
      if (d.minutes !== null && !entier(d.minutes, 1, 180)) return "La durée du bain va de 1 à 180 minutes. Laisse à zéro si tu ne veux pas la noter.";
    }
    if (e.type === "loisir") {
      if (!ACTIVITES.includes(d.activite)) return "Choisis une activité.";
      if (d.activite === "autre" ? typeof d.nom !== "string" || !d.nom.trim() || d.nom.length > 60 : d.nom !== null) return "Indique le nom de l'activité.";
      if (d.minutes !== null && !entier(d.minutes, 1, 720)) return "La durée va de 1 à 720 minutes. Laisse le champ vide si tu ne veux pas la noter.";
    }
    for (const n of [d.quantiteUrine, d.quantiteSelles, d.quantiteTetee]) {
      if (n !== undefined && n !== null && !entier(n, 1, 5)) return "Le niveau de la jauge n'est pas valable.";
    }
    for (const n of [d.posterieurRougeur, d.posterieurBoutons]) {
      if (n !== undefined && n !== null && !entier(n, 0, 5)) return "Le niveau de la jauge n'est pas valable.";
    }
    /* rot : absent ou null = non noté, ce qui n'est pas la même chose que « non ». */
    if (![undefined, null, "oui", "non"].includes(d.rot)) return "Le rot n'est pas valable.";
    if (e.type === "couche" && !d.urine && !d.selles) return "Choisis urine, selles ou les deux.";
    return null;
  }

  /* Contrôle un fichier avant de l'accepter : il a pu être abîmé ou modifié. */
  function erreurDocument(doc) {
    const non = "Ce fichier n'est pas une sauvegarde valable de l'app.";
    if (!doc || typeof doc !== "object" || !doc.espace || typeof doc.espace.id !== "string") return non;
    if (doc.versionFormat > VERSION_FORMAT) return "Cette sauvegarde vient d'une version plus récente de l'app.";
    if (doc.versionFormat !== VERSION_FORMAT) return non;
    for (const c of COLLECTIONS) {
      if (!Array.isArray(doc[c])) return non;
      const vus = new Set();
      for (const o of doc[c]) {
        if (!o || typeof o.id !== "string" || vus.has(o.id)) return non;
        vus.add(o.id);
      }
    }
    if (!doc.personnes.length) return non;
    const t = doc.espace.supprimes;
    if (t !== undefined && (!Array.isArray(t) || t.some((x) => !x || typeof x.enfantId !== "string" || !dateValide(x.le)))) return non;
    const { reunis, anciens } = doc.espace;
    if (reunis !== undefined && (!Array.isArray(reunis) || reunis.some((x) => !x || typeof x.de !== "string" || typeof x.vers !== "string"))) return non;
    if (anciens !== undefined && (!Array.isArray(anciens) || anciens.some((x) => typeof x !== "string"))) return non;
    const versionsOk = (v) => v === undefined || v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((n) => Number.isInteger(n) && n > 0);
    const suiviOk = (s) => s && Number.isInteger(s.revision) && s.revision > 0 && dateValide(s.modifieLe) && versionsOk(s.versions) &&
      (s.supprimeLe === null || dateValide(s.supprimeLe));
    const ids = new Set(doc.enfants.map((e) => e.id));
    for (const e of doc.enfants) {
      if (typeof e.prenom !== "string" || !e.prenom.trim() || !COULEURS.includes(e.couleur) ||
          ![undefined, null, true, false].includes(e.allaite) || ![undefined, null, "maternel", "artificiel"].includes(e.laitDefaut) || !photoValide(e.photo) || !plagesValides(e.plages) || ![undefined, null, ...PROPRETES].includes(e.proprete) ||
          (e.habitudes !== undefined && (!Array.isArray(e.habitudes) || !e.habitudes.every(habitudeValide))) || !["actif", "archive"].includes(e.statut) || !suiviOk(e.suivi)) return non;
      for (const j of [e.dateNaissance, e.datePrevue]) if (j !== null && !jourValide(j)) return non;
    }
    for (const a of doc.acces) if (typeof a.personneId !== "string" || !ROLES.includes(a.role) || [a.jusqua, a.depuis].some((x) => ![undefined, null].includes(x) && !dateValide(x)) ||
      ![undefined, null].includes(a.enfantIds) && (!Array.isArray(a.enfantIds) || a.enfantIds.some((x) => typeof x !== "string")) || (a.suivi !== undefined && !suiviOk(a.suivi))) return non;
    for (const p of doc.personnes) if (typeof p.nom !== "string" || !p.nom.trim() || ![null, true, false].includes(p.allaite) ||
      ![undefined, null].includes(p.qualite) && (typeof p.qualite !== "string" || !p.qualite.trim() || p.qualite.length > 40) || !suiviOk(p.suivi)) return non;
    for (const m of doc.soins) {
      if (!["medicament", "soin"].includes(m.genre) || typeof m.nom !== "string" || !m.nom.trim() || m.nom.length > 60 || !(m.enfantId === null || ids.has(m.enfantId)) ||
        (m.prevus !== undefined && (!Array.isArray(m.prevus) || m.prevus.some((p) => erreurPrevu(p) || !ids.has(p.enfantId)))) || !suiviOk(m.suivi)) return non;
    }
    for (const e of doc.evenements) {
      if (!ids.has(e.enfantId) || !suiviOk(e.suivi) || erreurEvenement(e)) return non;
      if (e.ecartee !== undefined && (!e.ecartee || erreurEvenement(e.ecartee) || !dateValide((e.ecartee.suivi || {}).modifieLe))) return non;
    }
    return null;
  }

  /* Comparaison qui ignore l'ordre des clés, et les champs « undefined » : ils disparaissent dans un fichier ou un code. */
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
    return JSON.stringify(v);
  }

  /* Le document sans un enfant : ni sa fiche, ni ses saisies, ni ce qui n'était prévu que pour lui.
     Un soin partagé reste pour les autres ; « ajuster » reçoit sa fiche déjà nettoyée. */
  function sansEnfant(doc, enfantId, ajuster) {
    return Object.assign({}, doc, {
      enfants: doc.enfants.filter((e) => e.id !== enfantId),
      evenements: doc.evenements.filter((e) => e.enfantId !== enfantId),
      soins: doc.soins.filter((s) => s.enfantId !== enfantId).map((s) => {
        if (!(s.prevus || []).some((p) => p.enfantId === enfantId)) return s;
        const prevus = s.prevus.filter((p) => p.enfantId !== enfantId);
        return ajuster ? ajuster(s, prevus) : Object.assign({}, s, { prevus });
      })
    });
  }
  const traces = (doc) => doc.espace.supprimes || [];
  const avecTraces = (doc, supprimes) => Object.assign({}, doc, { espace: Object.assign({}, doc.espace, { supprimes }) });

  /* Pour choisir le dessin d'un enfant, et rien d'autre : ces âges ne disent rien de son développement. */
  function trancheAge(naissance, maintenant) {
    if (!naissance || naissance > versIso(maintenant).slice(0, 10)) return null;
    const [a, m, j] = naissance.split("-").map(Number), n = new Date(maintenant);
    const mois = (n.getFullYear() - a) * 12 + n.getMonth() - (m - 1) - (n.getDate() < j ? 1 : 0);
    return mois < 12 ? "nourrisson" : mois < 36 ? "bambin" : "petit";
  }
  /* Une photo est une petite image JPEG rangée dans la fiche de l'enfant. Rien d'autre n'est accepté dans une sauvegarde. */
  const photoValide = (p) => p === undefined || p === null || typeof p === "string" && p.length <= 80000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(p);

  /* Comment la tétée s'est passée, sein par sein. Absent ou null = non noté, ce qui n'est pas « moyenne ». */
  const QUALITES = ["difficile", "moyenne", "bonne"];
  /* La somme n'a de sens que si les deux durées sont notées. */
  const totalTetee = (d) => d.minGauche && d.minDroite ? d.minGauche + d.minDroite : null;

  /* Suppression définitive. Il ne reste qu'un identifiant tiré au hasard et une date, sans prénom ni donnée de santé :
     ils servent à demander avant qu'une ancienne sauvegarde ne fasse revenir l'enfant. */
  function supprimerEnfant(doc, enfantId, meta, maintenant) {
    return avecTraces(sansEnfant(doc, enfantId, (s, prevus) => reviser(s, { prevus }, meta, maintenant)),
      [...traces(doc).filter((t) => t.enfantId !== enfantId), { enfantId, le: versIso(maintenant) }]);
  }

  /* Enfants supprimés ici et encore présents dans la sauvegarde reçue. */
  const supprimesDans = (doc, recu) => traces(doc).map((t) => ({ enfant: recu.enfants.find((e) => e.id === t.enfantId), le: t.le })).filter((x) => x.enfant);

  /* Fusion d'une sauvegarde qui contient des enfants supprimés : seuls ceux de « reviennent » sont repris. */
  function fusionnerSans(doc, recu, reviennent, meta, maintenant) {
    let filtre = recu;
    for (const { enfant } of supprimesDans(doc, recu)) if (!reviennent.includes(enfant.id)) filtre = sansEnfant(filtre, enfant.id);
    const r = fusionner(doc, filtre);
    /* Les soins partagés ont pu changer depuis : on n'y rajoute que ce qui était prévu pour ces enfants. */
    const soins = r.doc.soins.map((s) => {
      const autre = filtre.soins.find((x) => x.id === s.id);
      const manque = autre ? (autre.prevus || []).filter((p) => reviennent.includes(p.enfantId) && !(s.prevus || []).some((q) => q.enfantId === p.enfantId)) : [];
      return manque.length ? reviser(s, { prevus: [...(s.prevus || []), ...manque] }, meta, maintenant) : s;
    });
    return { doc: avecTraces(Object.assign({}, r.doc, { soins }), traces(doc).filter((t) => !reviennent.includes(t.enfantId))), bilan: r.bilan };
  }

  /* « avant » : a est connu de b, et b l'a changé depuis. « parallele » : chacun a changé l'objet sans voir l'autre. */
  function relation(a, b) {
    const x = comptes(a), y = comptes(b), cles = [...new Set([...Object.keys(x), ...Object.keys(y)])];
    const plus = cles.some((c) => (x[c] || 0) > (y[c] || 0)), moins = cles.some((c) => (x[c] || 0) < (y[c] || 0));
    return plus && moins ? "parallele" : plus ? "apres" : moins ? "avant" : "egal";
  }

  /* Deux versions changées en parallèle. Le résultat ne dépend pas du téléphone qui fait le calcul : les deux arrivent au même.
     Une suppression l'emporte, sinon la modification la plus récente. L'autre version d'une saisie est gardée dans « ecartee ». */
  function reunirVersions(a, b, collection) {
    const nue = (o) => { const n = Object.assign({}, o, { suivi: Object.assign({}, o.suivi) }); delete n.ecartee; delete n.suivi.versions; delete n.suivi.revision; return n; };
    const rang = (o) => [o.suivi.supprimeLe ? 1 : 0, Date.parse(o.suivi.modifieLe), stable(o)];
    const ordre = (m, n) => { const x = rang(m), y = rang(n), i = [0, 1, 2].find((k) => x[k] !== y[k]); return i === undefined ? 0 : x[i] > y[i] ? -1 : 1; };
    const candidats = [a, b, a.ecartee, b.ecartee].filter(Boolean).map(nue).sort(ordre).filter((o, i, l) => !i || stable(o) !== stable(l[i - 1]));
    const versions = Object.assign({}, comptes(a));
    for (const [c, n] of Object.entries(comptes(b))) versions[c] = Math.max(versions[c] || 0, n);
    const gagnant = Object.assign({}, candidats[0]);
    gagnant.suivi = Object.assign({}, gagnant.suivi, { revision: Math.max(a.suivi.revision, b.suivi.revision), versions });
    const contenu = (o) => stable([o.debut, o.fin, o.details, o.note, o.enfantId, !!o.suivi.supprimeLe]);
    const autre = candidats.find((o) => contenu(o) !== contenu(candidats[0]));
    if (collection === "evenements") { if (autre) gagnant.ecartee = autre; }
    /* Une fiche : ce que la version gardée ne dit pas est repris de l'autre, par exemple une date de naissance. */
    else for (const o of candidats.slice(1)) for (const [c, v] of Object.entries(o)) if (gagnant[c] === undefined || gagnant[c] === null) gagnant[c] = v;
    return gagnant;
  }

  /* L'objet à garder entre le local et le reçu. */
  function choisir(ici, o, collection) {
    if (stable(ici) === stable(o)) return ici;
    if (!o.suivi && !ici.suivi) return stable(o) > stable(ici) ? o : ici;
    if (!o.suivi || !ici.suivi) return o.suivi ? o : ici;
    const r = relation(ici, o);
    /* La photo ne passe pas par les QR codes : un fichier apporte ensuite celle qui manquait. */
    if (r === "egal" && (ici.photoEnAttente || o.photoEnAttente)) return ici.photoEnAttente && !o.photoEnAttente ? o : ici;
    return r === "avant" ? o : r === "apres" ? ici : reunirVersions(ici, o, collection);
  }

  /* Le même enfant, ou la même personne, avait été créé sur deux téléphones : « reunis » dit quelle fiche remplace l'autre.
     Une saisie arrivée plus tard d'un troisième téléphone retrouve ainsi la bonne fiche. */
  function appliquerReunis(doc, connus) {
    const vers = new Map((doc.espace.reunis || []).map((x) => [x.de, x.vers]));
    if (!vers.size) return doc;
    const la = new Set([...(connus || doc).enfants, ...(connus || doc).personnes].map((o) => o.id));
    const but = (id) => { let n = id; for (let i = 0; vers.has(n) && i <= vers.size; i++) n = vers.get(n); return la.has(n) ? n : id; };
    const sans = (l) => l.filter((o) => but(o.id) === o.id);
    const porter = (cle) => (o) => o[cle] && but(o[cle]) !== o[cle] ? Object.assign({}, o, { [cle]: but(o[cle]) }) : o;
    return Object.assign({}, doc, { enfants: sans(doc.enfants), personnes: sans(doc.personnes), acces: doc.acces.map(porter("personneId")).map((a) => !(a.enfantIds || []).some((id) => but(id) !== id) ? a : Object.assign({}, a, { enfantIds: [...new Set(a.enfantIds.map(but))] })), evenements: doc.evenements.map(porter("enfantId")),
      soins: doc.soins.map(porter("enfantId")).map((s) => !(s.prevus || []).some((p) => but(p.enfantId) !== p.enfantId) ? s
        : Object.assign({}, s, { prevus: s.prevus.map(porter("enfantId")).filter((p, i, l) => l.findIndex((q) => q.enfantId === p.enfantId) === i) })) });
  }
  /* Garde la fiche la plus ancienne : deux téléphones qui répondent chacun de leur côté font le même choix. */
  function reunir(doc, collection, a, b, meta, maintenant) {
    const [garde, autre] = [a, b].sort((x, y) => Date.parse(x.suivi.creeLe || 0) - Date.parse(y.suivi.creeLe || 0) || (x.id < y.id ? -1 : 1));
    const manque = {};
    for (const [c, v] of Object.entries(autre)) if (!["id", "suivi", "photoEnAttente"].includes(c) && (garde[c] === undefined || garde[c] === null) && v !== null && v !== undefined) manque[c] = v;
    return appliquerReunis(Object.assign({}, doc, {
      [collection]: doc[collection].map((o) => o.id === garde.id && Object.keys(manque).length ? reviser(o, manque, meta, maintenant) : o),
      espace: Object.assign({}, doc.espace, { reunis: [...(doc.espace.reunis || []), { de: autre.id, vers: garde.id }] })
    }));
  }

  /* Deux suivis viennent de la même famille s'ils ont, ou ont eu, le même espace. */
  const espacesDe = (doc) => [doc.espace.id, ...(doc.espace.anciens || [])];
  const memeFamille = (a, b) => espacesDe(a).some((id) => espacesDe(b).includes(id));
  function reunirEspaces(a, b) {
    const [e, f] = [a.espace, b.espace].sort((x, y) => Date.parse(x.creeLe) - Date.parse(y.creeLe) || (x.id < y.id ? -1 : 1));
    const anciens = [...new Set([...espacesDe(a), ...espacesDe(b)])].filter((id) => id !== e.id).sort();
    const reunis = [...new Map([...(e.reunis || []), ...(f.reunis || [])].map((x) => [x.de + ">" + x.vers, x])).entries()].sort((x, y) => x[0] < y[0] ? -1 : 1).map((x) => x[1]);
    const espace = Object.assign({}, e, anciens.length && { anciens }, reunis.length && { reunis });
    delete espace.supprimes;
    return Object.assign(espace, a.espace.supprimes && { supprimes: a.espace.supprimes });
  }

  /* Fusion objet par objet. Des saisies différentes s'ajoutent. Pour une même saisie, la version qui connaît l'autre gagne ;
     si les deux ont changé en parallèle, voir reunirVersions. */
  function fusionner(ici, la) {
    const espace = reunirEspaces(ici, la), connus = { enfants: [...ici.enfants, ...la.enfants], personnes: [...ici.personnes, ...la.personnes] };
    /* Les deux côtés passent d'abord aux mêmes fiches : sinon une saisie déplacée ressemblerait à une correction. */
    const [local, recu] = [ici, la].map((d) => appliquerReunis(Object.assign({}, d, { espace }), connus));
    const doc = Object.assign({}, local);
    const bilan = { ajoutes: 0, misAJour: 0, conflits: 0 };
    const changements = [], enConflit = [], nouveaux = [];
    for (const c of COLLECTIONS) {
      const parId = new Map(local[c].map((o) => [o.id, o]));
      for (const o of recu[c]) {
        const ici = parId.get(o.id);
        if (!ici) {
          parId.set(o.id, o); changements.push({ collection: c, objet: o });
          if (c === "evenements" || c === "enfants") { bilan.ajoutes++; nouveaux.push(o.id); }
          continue;
        }
        const garde = choisir(ici, o, c);
        if (garde === ici) continue;
        parId.set(o.id, garde);
        if (stable(garde) === stable(ici)) continue;
        changements.push({ collection: c, objet: garde });
        if (garde.ecartee && stable(garde.ecartee) !== stable(ici.ecartee || null) && garde !== o) { bilan.conflits++; enConflit.push(o.id); }
        else if (o.suivi) bilan.misAJour++;
      }
      doc[c] = Array.from(parId.values());
    }
    return { doc, changements, bilan, enConflit, nouveaux };
  }

  /* Âge en semaines et jours, puis en mois. L'âge corrigé part de la date prévue. */
  function age(jourDepart, maintenant) {
    if (!jourDepart) return "";
    const [a, m, j] = jourDepart.split("-").map(Number);
    const n = new Date(maintenant);
    const jours = Math.round((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(a, m - 1, j)) / JOUR);
    if (jours < 0) return "";
    if (jours < 14) return jours + (jours > 1 ? " jours" : " jour");
    if (jours < 92) return Math.floor(jours / 7) + " semaines";
    let mois = (n.getFullYear() - a) * 12 + n.getMonth() - (m - 1);
    if (n.getDate() < j) mois--;
    return mois + " mois";
  }

  return { VERSION_FORMAT, COLLECTIONS, COULEURS, TYPES, JOUR, nouvelId, versIso, documentVide, suiviNeuf, reviser, trierEnfants,
    estRepas, vivants, mlBus, dernier, consommation, resumeEnfant, duree, erreurEvenement, erreurDocument, fusionner, relation, age, echelleBiberon, repasRegle, repasPropose,
    decalerJour, dureeSommeil, logosDe, bilanJour, peutNoterRot, migrer, cleNom, memeSoin, soinsPour, soinsPrevus, erreurPrevu, derniereFois, nouvelleResponsable, admins, droits, PROFILS, accesPour, ACTIVITES, HYGIENE, THEMES, THEME_DE, themeSuivi, suivi, evenementSuivi, HUMEURS, PROPRETES, ETAPES, historiqueMesure, ecartEtonnant, etapesDe, etapesOffertes, premierCoiffeur, finVue, MOMENTS, PLAGES, plagesDe, plageValide, estLaNuit, journee, trancheEcran, repasEntier, rotProposable, changementsLait, HABITUDES, habitudeValide, memeHabitude, attentes, supprimerEnfant, supprimesDans, fusionnerSans, stable, sansEnfant, memeFamille, reunir, QUALITES, trancheAge, photoValide, bilanEntre, totalTetee, plusRecent };
});
