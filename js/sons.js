/* De petits sons quand une saisie est enregistrée. Coupés au départ.
   Les bruits (prout, eau, voix) viennent de bruits.js, et quelques notes simples sont ici : aucun fichier, aucun réseau.
   Le choix est gardé sur l'appareil, à part des données : chaque téléphone a le sien. */
(function (racine) {
  "use strict";
  const CLE = "babytracker-sons";
  const MODES = [["rien", "Aucun"], ["tout", "Tous"], ["choix", "Je choisis"]];
  /* [fréquence de départ, fréquence d'arrivée, début, durée, force, forme] ; temps en secondes. */
  const NOTES = {
    soin: [[880, 880, 0, 0.28, 0.5, "sine"], [1319, 1319, 0.14, 0.42, 0.4, "sine"]],
    etape: [[523, 523, 0, 0.12, 0.5, "triangle"], [523, 523, 0.14, 0.1, 0.5, "triangle"], [784, 784, 0.26, 0.4, 0.55, "triangle"]],
    autre: [[660, 660, 0, 0.22, 0.5, "sine"]],
    rappel: [[784, 784, 0, 0.3, 0.6, "sine"], [988, 988, 0.22, 0.45, 0.55, "sine"]]
  };
  const NOMS = [["pipi", "Pipi"], ["caca", "Caca"], ["couche", "Couche, sans pipi ni caca"], ["repas", "Repas"], ["rot", "Rot"], ["bain", "Bain, toilette"], ["sommeil", "Dodo"], ["loisir", "Loisir"], ["rires", "Rire, joie"], ["pleurs", "Pleurs, bouderie"], ["soin", "Soin, température, visite, hygiène"], ["etape", "Moment important"], ["autre", "Le reste"]];
  const FORCE = 0.35, estBruit = (cle) => Bruits.NOMS.includes(cle), connu = (cle) => estBruit(cle) || Object.hasOwn(NOTES, cle);

  let choix = {};
  try { choix = JSON.parse(localStorage.getItem(CLE)) || {}; } catch (e) { console.warn(e); }
  choix = { mode: MODES.some(([m]) => m === choix.mode) ? choix.mode : "rien", types: Array.isArray(choix.types) ? choix.types.filter(connu) : ["pipi", "caca", "pleurs"], silenceNuit: choix.silenceNuit !== false, rappel: choix.rappel === true };
  function changer(nouveau) {
    choix = Object.assign({}, choix, nouveau);
    try { localStorage.setItem(CLE, JSON.stringify(choix)); return true; } catch (e) { console.warn(e); return false; }
  }

  /* Ce qu'un événement fait entendre. */
  function sonsDe(e) {
    const d = e.details;
    if (e.type === "couche") return d.urine || d.selles ? [d.urine && "pipi", d.selles && "caca"].filter(Boolean) : ["couche"];
    if (e.type === "pot") return d.urine || d.selles ? [d.urine && "pipi", d.selles && "caca"].filter(Boolean) : ["autre"];
    if (e.type === "biberon" || e.type === "allaitement") return ["repas", d.rot === "oui" && "rot"].filter(Boolean);
    if (e.type === "humeur") return [["joyeux", "rit"].includes(d.humeur) ? "rires" : ["pleure", "boude"].includes(d.humeur) ? "pleurs" : "autre"];
    if ((e.type === "loisir" && d.activite === "bain") || (e.type === "etape" && d.cle === "baignade") || (["loisir", "soin"].includes(e.type) && /(^|[^\p{L}])bains?($|[^\p{L}])/iu.test(d.nom || ""))) return ["bain"];
    /* De l'eau pour ce qui se lave, la note des soins pour le reste. */
    if (e.type === "hygiene") return [d.gestes.some((g) => ["bain", "toilette", "cheveux", "visage", "genitales"].includes(g)) ? "bain" : "soin"];
    return [["sommeil", "loisir", "etape"].includes(e.type) ? e.type : "soin"];
  }

  /* Un bruit est calculé une seule fois, puis gardé en mémoire tant que l'app est ouverte. */
  const faits = {};
  const bruit = (cle) => faits[cle] || (faits[cle] = Bruits.fabriquer(cle));
  const duree = (cle) => estBruit(cle) ? bruit(cle).length / Bruits.FREQUENCE : Math.max(...NOTES[cle].map((n) => n[2] + n[3]));
  function composer(ctx, cle, quand) {
    if (estBruit(cle)) {
      const valeurs = bruit(cle), memoire = ctx.createBuffer(1, valeurs.length, Bruits.FREQUENCE), source = ctx.createBufferSource();
      memoire.getChannelData(0).set(valeurs);
      source.buffer = memoire;
      source.connect(ctx.destination);
      source.start(quand);
      return;
    }
    for (const [de, a, t, long, force, forme] of NOTES[cle]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), debut = quand + t;
      o.type = forme;
      o.frequency.setValueAtTime(de, debut);
      o.frequency.exponentialRampToValueAtTime(a, debut + long);
      /* Une montée et une descente douces évitent le claquement. */
      g.gain.setValueAtTime(0.0001, debut);
      g.gain.exponentialRampToValueAtTime(force * FORCE, debut + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, debut + long);
      o.connect(g).connect(ctx.destination);
      o.start(debut); o.stop(debut + long + 0.02);
    }
  }

  let ctx = null;
  const possible = () => !!(racine.AudioContext || racine.webkitAudioContext);
  /* Le navigateur n'autorise le son qu'à partir d'un appui. */
  function reveiller() {
    if (!possible()) return;
    if (!ctx) ctx = new (racine.AudioContext || racine.webkitAudioContext)();
    if (ctx.state !== "running") ctx.resume().catch((e) => console.warn(e));
  }
  /* Les bruits choisis sont calculés à l'avance, un par un, pour ne pas ralentir l'enregistrement. */
  function preparer() {
    const reste = actifs(Bruits.NOMS).find((cle) => !faits[cle]);
    if (reste) setTimeout(() => { bruit(reste); preparer(); }, 120);
  }
  let pret = "";
  document.addEventListener("click", () => {
    const voulu = actifs(Bruits.NOMS).join();
    if (voulu !== pret) { pret = voulu; preparer(); }
  });
  document.addEventListener("click", () => { if (choix.mode !== "rien" || choix.rappel) reveiller(); }, true);

  /* Deux sons au plus, l'un après l'autre : la saisie pour trois bébés ne fait pas un concert. */
  function jouer(cles) {
    if (!ctx) return;
    let quand = ctx.currentTime + 0.03;
    for (const cle of [...new Set(cles)].slice(0, 2)) { composer(ctx, cle, quand); quand += duree(cle) + 0.08; }
  }
  const actifs = (cles) => choix.mode === "tout" ? cles : choix.mode === "choix" ? cles.filter((c) => choix.types.includes(c)) : [];

  racine.Sons = {
    MODES, NOMS, sonsDe, composer, duree, changer, possible, lire: () => choix,
    pour(evenements, laNuit) { if (choix.mode !== "rien" && !(laNuit && choix.silenceNuit)) jouer(actifs(evenements.flatMap(sonsDe))); },
    rappeler(laNuit) { if (choix.rappel && !(laNuit && choix.silenceNuit)) jouer(["rappel"]); },
    ecouter(cle) { reveiller(); jouer([cle]); }
  };
})(self);
