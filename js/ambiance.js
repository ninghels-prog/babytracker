/* L'ambiance de l'app : le fond, et le mode clair ou sombre.
   Les couleurs de chaque fond sont dans style.css, les dessins sont ici.
   Le choix est gardé sur l'appareil, à part des données : il ne va pas dans la sauvegarde.
   Ce fichier est lu avant la page, pour ne pas éblouir la nuit avec un écran clair. */
(function (racine) {
  "use strict";
  const CLE = "babytracker-ambiance";
  const FONDS = [["animaux", "Petits animaux"], ["nuages", "Nuages"], ["etoiles", "Lune et étoiles"], ["feuilles", "Feuillage"], ["arcs", "Arcs-en-ciel"], ["uni", "Uni"]];
  const CLARTES = [["auto", "Comme l'appareil"], ["clair", "Clair"], ["sombre", "Sombre"]];
  const page = document.documentElement;
  const nuit = matchMedia("(prefers-color-scheme: dark)");

  /* Dessins : [forme, attributs]. Les classes m1 à m3 et le trait prennent les couleurs du fond choisi. */
  const rond = (cx, cy, r, c) => ["circle", { cx, cy, r, class: c }];
  const ovale = (cx, cy, rx, ry, c, angle) => ["ellipse", { cx, cy, rx, ry, class: c, transform: "rotate(" + (angle || 0) + " " + cx + " " + cy + ")" }];
  const chemin = (d, c, transform) => ["path", { d, class: c, transform: transform || "" }];
  const place = (x, y, taille, angle) => "translate(" + x + " " + y + ") rotate(" + (angle || 0) + ") scale(" + taille + ")";
  const NUAGE = "M-24 14a13 13 0 0 1-1-26a19 19 0 0 1 36-5a15.5 15.5 0 0 1 14 31z";
  const LUNE = "M8-21a22 22 0 1 0 14 29a18 18 0 0 1-14-29z";
  const ETOILE = "M0-10L2.9-3.7L9.7-3L4.7 1.7L6 8.4L0 5L-6 8.4L-4.7 1.7L-9.7-3L-2.9-3.7Z";
  const COEUR = "M0 7C-14-3-6-12 0-5C6-12 14-3 0 7Z";
  const ourson = (x, y) => [rond(x - 15, y - 14, 8, "m1"), rond(x + 15, y - 14, 8, "m1"), rond(x - 15, y - 14, 4, "m2"), rond(x + 15, y - 14, 4, "m2"),
    ovale(x, y, 22, 19, "m1"), ovale(x, y + 7, 9, 7, "m3"), rond(x - 8, y - 4, 2, "m2"), rond(x + 8, y - 4, 2, "m2"), ovale(x, y + 4, 3, 2, "m2")];
  const lapin = (x, y) => [ovale(x - 8, y - 24, 5.5, 15, "m1", -8), ovale(x + 8, y - 24, 5.5, 15, "m1", 8), ovale(x - 8, y - 24, 2.5, 10, "m3", -8), ovale(x + 8, y - 24, 2.5, 10, "m3", 8),
    ovale(x, y, 19, 17, "m1"), rond(x - 7, y - 2, 2, "m2"), rond(x + 7, y - 2, 2, "m2"), ovale(x, y + 4, 2.5, 1.8, "m2")];
  const poussin = (x, y) => [chemin("M-3-17q3-7 5 0", "t2", place(x, y, 1)), rond(x, y, 17, "m1"), rond(x - 6, y - 4, 2, "m2"), rond(x + 6, y - 4, 2, "m2"), chemin("M-4 1h8l-4 5z", "m2", place(x, y, 1))];
  const branche = (x, y, angle, c) => [["g", { transform: place(x, y, 1, angle) }, [chemin("M0 32Q4 0 0-28", "t2"), ovale(0, -33, 5, 10, c),
    ...[-16, 0, 16].flatMap((h) => [ovale(-11, h - 4, 5, 11, c, -52), ovale(13, h - 4, 5, 11, c, 52)])]]];
  const arc = (x, y) => [[24, "t1"], [16.5, "t2"], [9, "t3"]].map(([r, c]) => chemin("M" + (x - r) + " " + y + "a" + r + " " + r + " 0 0 1 " + 2 * r + " 0", "epais " + c));
  const DESSINS = {
    animaux: [...ourson(42, 48), ...lapin(132, 134), ...poussin(136, 40), ...poussin(36, 142), chemin(COEUR, "m3", place(88, 92, .8)), rond(88, 14, 3, "m3"), rond(8, 94, 3, "m3"), rond(174, 86, 3, "m3"), rond(86, 164, 3, "m3")],
    nuages: [chemin(NUAGE, "m1", place(48, 46, 1.15)), chemin(NUAGE, "m3", place(134, 92, .8)), chemin(NUAGE, "m1", place(52, 142, .75)), chemin(NUAGE, "m3", place(140, 22, .5)), chemin(NUAGE, "m1", place(142, 158, .5))],
    etoiles: [chemin(LUNE, "m2", place(46, 48, .95)), chemin(ETOILE, "m1", place(132, 36, 1.1, 12)), chemin(ETOILE, "m1", place(100, 106, .7, -10)), chemin(LUNE, "m1", place(142, 136, .6, 20)), chemin(ETOILE, "m2", place(38, 136, .9, 8)),
      rond(90, 24, 2.5, "m1"), rond(86, 66, 2, "m2"), rond(158, 82, 2.5, "m1"), rond(14, 94, 2.5, "m1"), rond(88, 156, 2.5, "m1")],
    feuilles: [...branche(46, 48, 24, "m1"), ...branche(134, 128, -28, "m1"), ovale(132, 38, 6, 13, "m2", 50), ovale(46, 136, 6, 13, "m2", -40), rond(92, 88, 4, "m2"), rond(16, 98, 3, "m1"), rond(94, 164, 3, "m1"), rond(168, 74, 3, "m1")],
    arcs: [...arc(46, 54), ...arc(134, 144), chemin(COEUR, "m1", place(134, 46, 1.1)), chemin(COEUR, "m3", place(44, 128, 1.1)), rond(92, 20, 3, "m2"), rond(90, 90, 3.5, "m2"), rond(16, 92, 3, "m3"), rond(164, 92, 3, "m1"), rond(92, 158, 3, "m3")],
    uni: []
  };

  function noeud([nom, attributs, enfants]) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", nom);
    for (const [k, v] of Object.entries(attributs)) if (v !== "") n.setAttribute(k, v);
    n.append(...(enfants || []).map(noeud));
    return n;
  }
  /* Le motif se répète tous les 180 points. « id » doit être unique dans la page. */
  function motif(fond, id, taille) {
    return noeud(["svg", { class: "motif", "aria-hidden": "true" }, [
      ["pattern", { id, width: 180, height: 180, patternUnits: "userSpaceOnUse", patternTransform: "scale(" + (taille || 1) + ")" }, DESSINS[fond]],
      ["rect", { width: "100%", height: "100%", fill: "url(#" + id + ")" }]]]);
  }

  const connu = (liste, v) => liste.some(([cle]) => cle === v) ? v : liste[0][0];
  let choix = {};
  try { choix = JSON.parse(localStorage.getItem(CLE)) || {}; } catch (e) { console.warn(e); }
  choix = { fond: connu(FONDS, choix.fond), clarte: connu(CLARTES, choix.clarte) };

  const sombre = () => choix.clarte === "sombre" || (choix.clarte === "auto" && nuit.matches);
  function appliquer() {
    page.dataset.fond = choix.fond;
    page.toggleAttribute("data-sombre", sombre());
    const couleur = getComputedStyle(page).getPropertyValue("--fond").trim();
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) if (couleur) m.content = couleur;
    const decor = document.getElementById("decor");
    if (decor) decor.replaceChildren(motif(choix.fond, "motif-page"));
  }
  /* Renvoie faux si l'appareil refuse de garder le choix. */
  function changer(nouveau) {
    choix = Object.assign({}, choix, nouveau);
    appliquer();
    try { localStorage.setItem(CLE, JSON.stringify(choix)); return true; } catch (e) { console.warn(e); return false; }
  }
  nuit.addEventListener("change", appliquer);
  document.addEventListener("DOMContentLoaded", appliquer);
  appliquer();

  racine.Ambiance = { FONDS, CLARTES, motif, changer, sombre, lire: () => choix };
})(self);
