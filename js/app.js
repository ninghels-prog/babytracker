(function () {
  "use strict";
  const R = self.Regles, A = self.Ambiance, V = self.Verrou, I = self.Installation, M = self.MiseAJour, S = self.Sons, P = self.Rappels, E = self.Echange;
  const B = self.Stockage;
  let base = B.BASE, stockage = B.stockageLocal(base);
  let familles = []; /* les suivis présents sur ce téléphone : { base, doc, meta }, chacun dans sa propre base */
  const ecran = document.getElementById("ecran");
  const barre = document.getElementById("actions");
  const annonce = document.getElementById("annonce");
  const feuille = document.getElementById("feuille");

  let doc = null, meta = null;
  const ecartes = new Set(); /* enfants décochés sur l'accueil ; vide = tous sélectionnés */
  let ficheEntiere = false; /* fiche du jour : toutes les saisies, ou les six dernières */
  let ouvert = false; /* vrai quand le code admin vient d'être donné ; se referme en changeant d'écran */
  let vue = "accueil", fiche = null, horsVue = new Set(), joursVisibles = 7;
  let mode = "jour", jourVu = R.decalerJour(new Date(), 0);
  const logosVus = new Set(); /* logos choisis dans l'historique ; vide = la vue de départ, sans les rots */
  let toutVoir = false; /* vrai = tout, rots compris */
  let logoMois = null; /* le mois ne montre qu'un logo à la fois */

  /* ---------- Outils ---------- */

  /* Tout texte passe par des nœuds de texte, jamais par du HTML : un prénom
     ou une note importés ne peuvent donc pas exécuter de code. */
  function el(nom, props, ...enfants) {
    const n = document.createElement(nom);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k in n && k !== "list" && k !== "form") n[k] = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...enfants.flat().filter((e) => e !== null && e !== undefined && e !== false));
    return n;
  }
  const bouton = (texte, action, classe) => el("button", { type: "button", className: "bouton " + (classe || ""), onclick: action }, texte);
  const lien = (texte, action) => el("button", { type: "button", className: "lien", onclick: action }, texte);
  /* Le rond d'un enfant, à sa couleur : sa photo, sinon un dessin selon son âge, sinon son initiale.
     L'initiale reste dans un coin quand le rond est assez grand. Le prénom est toujours écrit à côté. */
  const SILHOUETTES = {
    nourrisson: [["circle", { cx: 20, cy: 12, r: 6.5 }], ["path", { d: "M11 23Q20 17 29 23Q31 33 20 37Q9 33 11 23Z" }], ["path", { d: "M12 26Q20 26 27 34", class: "pli" }]],
    bambin: [["circle", { cx: 20, cy: 11, r: 7 }], ["path", { d: "M14 20h12l2 11H12Z" }], ["path", { d: "M14 32H7M26 32h7M13 22l-4 5M27 22l4 5", class: "membre" }]],
    petit: [["circle", { cx: 20, cy: 8.5, r: 5.5 }], ["path", { d: "M15 16h10v11H15Z" }], ["path", { d: "M17 26v10M23 26v10M15 18l-6 5M25 18l6 5", class: "membre" }]]
  };
  function badge(e, grand) {
    const initiale = Array.from(e.prenom.trim())[0].toUpperCase(), age = R.trancheAge(e.dateNaissance, new Date());
    const image = e.photo ? el("img", { src: e.photo, alt: "", draggable: false })
      : age && svg("svg", { viewBox: "0 0 40 40", class: "silhouette a-" + age }, ...SILHOUETTES[age].map(([t, a]) => svg(t, a)));
    return el("span", { className: "badge c-" + e.couleur + (grand ? " grand-badge" : "") + (e.photo ? " a-photo" : ""), "aria-hidden": "true" }, image || initiale, image && el("span", { className: "coin" }, initiale));
  }
  function svg(nom, attributs, ...enfants) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", nom);
    for (const [k, v] of Object.entries(attributs || {})) n.setAttribute(k, v);
    n.append(...enfants);
    return n;
  }
  /* Ce que cet appareil suit. Un thème retiré disparaît de l'écran, et ses saisies restent enregistrées. */
  const caches = () => meta && Array.isArray(meta.caches) ? meta.caches : [];
  const vu = (cle) => R.suivi(caches(), cle), themeVu = (theme) => R.themeSuivi(caches(), theme);
  const montre = (e) => R.evenementSuivi(caches(), e);
  /* Une habitude relie des genres, qui portent les noms des thèmes. */
  const habitudeVue = (h) => themeVu(h.prevoir) && (!h.apres || themeVu(h.apres));
  const enfantVu = (enfant) => Object.assign({}, enfant, { habitudes: habitudesDe(enfant).filter(habitudeVue) });
  const prevusDe = (enfant, maintenant) => R.soinsPrevus(doc.soins, doc.evenements, enfant.id, maintenant).filter((x) => vu(x.soin.genre));
  const logosGenre = (genre) => { const l = LOGOS_GENRE[genre].filter(vu); return l.length ? l : ((R.THEMES[genre] || {}).principaux || []).filter(vu).slice(0, 1); };
  const actifs = () => doc.enfants.filter((e) => e.statut === "actif");
  const responsables = () => doc.personnes.filter((p) => !p.suivi.supprimeLe);
  const responsable = () => doc.personnes.find((p) => p.id === meta.personneId) || responsables()[0];
  const estAdmin = (p) => R.admins(doc).some((x) => x.id === (p || responsable()).id);
  const droitsDe = (p) => R.droits(doc, p.id, new Date());
  const accesFini = () => droitsDe(responsable()).fini;
  const peutRegler = () => droitsDe(responsable()).reglages;
  /* Vrai, avec un message, si la personne peut seulement consulter. */
  const lectureSeule = () => !droitsDe(responsable()).noter && (annoncer("Tu peux consulter, mais pas noter. Un admin peut changer tes droits."), true);
  const selection = () => actifs().filter((e) => !ecartes.has(e.id));
  const enfantDe = (id) => doc.enfants.find((e) => e.id === id);
  const heure = (iso) => new Date(iso).toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
  const pourChamp = (date) => R.versIso(date).slice(0, 16);
  const depuisChamp = (v) => { const d = new Date(v); return v && !Number.isNaN(+d) ? R.versIso(d) : ""; };
  /* Le champ ne montre pas les secondes : sans modification, on garde l'heure exacte. */
  const lireHeure = (champ, origine) => origine && champ.value === pourChamp(origine) ? origine : depuisChamp(champ.value);

  let minuterie;
  function annoncer(texte, annuler, preciser) {
    clearTimeout(minuterie);
    annonce.replaceChildren(el("span", {}, texte));
    if (preciser) annonce.append(lien("Préciser", () => { annonce.hidden = true; preciser(); }));
    if (annuler) annonce.append(lien("Annuler", async () => { annonce.hidden = true; await annuler(); }));
    annonce.hidden = false;
    minuterie = setTimeout(() => { annonce.hidden = true; }, annuler ? 10000 : 5000);
  }

  let surDonnees = null; /* ce qu'une feuille ouverte doit redessiner quand les données changent */
  /* On écrit d'abord sur l'appareil, et l'écran ne change que si l'écriture a réussi. */
  async function appliquer(changements, nouvelleMeta) {
    /* La famille affichée peut changer pendant l'écriture : la suite ne touche que celle-ci. */
    const s = stockage, d = doc;
    try {
      await s.enregistrer(changements, nouvelleMeta);
    } catch (e) {
      console.error(e);
      throw new Error("L'enregistrement a échoué : rien n'a été sauvegardé. Vérifie l'espace libre du téléphone, puis réessaie.");
    }
    if (s !== stockage) return;
    if (nouvelleMeta) meta = nouvelleMeta;
    for (const { collection, objet } of changements) {
      const i = d[collection].findIndex((o) => o.id === objet.id);
      if (i < 0) d[collection].push(objet); else d[collection][i] = objet;
    }
    afficher();
    if (surDonnees) surDonnees();
  }
  async function essayer(action) {
    try { await action(); } catch (e) { annoncer(e.message); }
  }
  const changer = (evenements) => appliquer(evenements.map((objet) => ({ collection: "evenements", objet })));
  const reviser = (e, changements) => R.reviser(e, changements, meta, new Date());
  /* Un son sur ce téléphone, si la personne l'a voulu. Les corrections restent muettes. */
  const sonner = (nouveaux) => S.pour(nouveaux, nuitQuelquePart(new Date()));
  const courant = (e) => doc.evenements.find((x) => x.id === e.id);

  /* ---------- Feuille de saisie ---------- */

  function ouvrir(titre, contenu, valider, options) {
    const o = options || {};
    const erreur = el("p", { className: "erreur", role: "alert", hidden: true });
    let occupe = false;
    const form = el("form", {
      noValidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (occupe) return;
        occupe = true;
        erreur.hidden = true;
        try {
          await valider();
          feuille.close();
        } catch (e) {
          erreur.textContent = e.message;
          erreur.hidden = false;
        } finally { occupe = false; }
      }
    }, el("h1", { id: "feuille-titre", tabIndex: -1, autofocus: true }, (o.logos || []).map((c) => logo(c, 26)), titre), contenu,
      el("div", { className: "pied" }, erreur,
        el("div", { className: "rang" },
          bouton("Fermer", () => feuille.close()),
          o.supprimer && bouton(o.texteSupprimer || "Supprimer", () => essayer(async () => { await o.supprimer(); feuille.close(); }), "danger"),
          el("button", { type: "submit", className: "bouton " + (o.classe || "principal") }, o.action || "Enregistrer"))));
    feuille.replaceChildren(form);
    if (!feuille.open) feuille.showModal();
    feuille.scrollTop = 0;
  }

  const champ = (libelle, controle) => el("label", { className: "champ" }, el("span", {}, libelle), controle);

  function choix(legende, valeurs, valeur, auChangement) {
    const nom = R.nouvelId("choix");
    const f = el("fieldset", {}, el("legend", {}, legende), el("div", { className: "choix" },
      valeurs.map(([v, texte]) => el("label", {},
        el("input", { type: "radio", name: nom, value: v, checked: v === valeur, onchange: () => auChangement && auChangement() }),
        el("span", {}, texte)))));
    return {
      noeud: f,
      lire: () => { const c = f.querySelector("input:checked"); return c ? c.value : ""; },
      ecrire: (v) => { for (const i of f.querySelectorAll("input")) i.checked = i.value === v; }
    };
  }

  /* Nombre saisi au clavier, par boutons, ou avec un curseur si « echelle » est donnée.
     Le clavier reste exact au ml près, quel que soit le pas du curseur. */
  function nombre(libelle, valeur, pasInitial, auChangement, avecCurseur) {
    let pas = pasInitial;
    const entree = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", value: valeur === null ? "" : String(valeur), "aria-label": libelle, oninput: () => auChangement && auChangement() });
    const curseur = avecCurseur && el("input", { type: "range", className: "curseur", min: "0", "aria-label": libelle + " : curseur", oninput: () => { entree.value = curseur.value; auChangement(); } });
    const bouger = (sens) => {
      const n = parseInt(entree.value, 10) || 0;
      entree.value = String(Math.max(0, n + sens * pas));
      if (auChangement) auChangement();
    };
    const lire = () => { const t = entree.value.trim(); return t === "" ? null : /^\d+$/.test(t) ? Number(t) : NaN; };
    return {
      noeud: el("div", { className: "champ" }, el("span", {}, libelle), el("div", { className: "pas" },
        el("button", { type: "button", "aria-label": libelle + " : moins", onclick: () => bouger(-1) }, "−"),
        entree,
        el("button", { type: "button", "aria-label": libelle + " : plus", onclick: () => bouger(1) }, "+")), curseur),
      /* vide -> null, saisie illisible -> NaN (refusée ensuite par les règles) */
      lire,
      ecrire: (v) => { entree.value = v === null || Number.isNaN(v) ? "" : String(v); },
      echelle(e) {
        pas = e.pas;
        curseur.max = String(e.max);
        curseur.step = String(e.pas);
        curseur.value = String(lire() || 0);
        curseur.setAttribute("aria-valuetext", (lire() || 0) + " ml");
      }
    };
  }

  /* Jauge facultative de 1 à 5. Tant qu'on n'y touche pas, rien n'est enregistré. */
  const NIVEAUX = ["Très peu", "Peu", "Moyen", "Beaucoup", "Énormément"];
  function jauge(libelle, valeur, petite, grande, options) {
    const { min, noms, auChangement } = Object.assign({ min: 1, noms: NIVEAUX }, options);
    let v = valeur ?? null;
    const curseur = el("input", { type: "range", className: "curseur", min: String(min), max: "5", step: "1", "aria-label": libelle });
    const etat = el("strong", {});
    const effacer = lien("Effacer", () => { v = null; montrer(); });
    const montrer = () => {
      curseur.value = String(v ?? (min ? 3 : 0));
      curseur.classList.toggle("vide", v === null);
      etat.textContent = v === null ? "Non précisé" : noms[v - min];
      curseur.setAttribute("aria-valuetext", etat.textContent);
      effacer.hidden = v === null;
      if (auChangement) auChangement(v);
    };
    const poser = () => { v = Number(curseur.value); montrer(); };
    curseur.addEventListener("input", poser);
    curseur.addEventListener("click", poser); /* toucher le milieu ne déclenche pas « input » */
    montrer();
    return {
      noeud: el("div", { className: "champ jauge" }, el("span", {}, libelle),
        el("div", { className: "glissiere" }, petite, curseur, grande), el("div", { className: "etat" }, etat, effacer)),
      lire: () => v, ecrire: (n) => { v = n; montrer(); }
    };
  }

  const ROUGEURS = ["Aucune", "Très légère", "Légère", "Moyenne", "Forte", "Très forte"];
  const BOUTONS = ["Aucun", ...NIVEAUX];

  const goutte = (taille) => svg("svg", { viewBox: "0 0 24 30", width: taille * 0.8, height: taille, class: "goutte", "aria-hidden": "true" },
    svg("path", { d: "M12 1C12 1 2 13 2 20a10 9 0 0 0 20 0C22 13 12 1 12 1Z" }));

  const caca = (taille) => svg("svg", { viewBox: "0 0 40 36", width: taille * 1.1, height: taille, class: "caca", "aria-hidden": "true" },
    svg("path", { d: "M21 1c1 5 8 5 8 11 0 1 0 2-1 3 5 0 7 7 3 10 6 0 7 10 0 10H9c-7 0-6-10 0-10-4-3-2-10 3-10-2-7 8-7 9-14Z" }),
    svg("circle", { cx: 15, cy: 22, r: 2.6 }), svg("circle", { cx: 25, cy: 22, r: 2.6 }), svg("path", { d: "M14 28q6 5 12 0Z", class: "sourire" }));

  /* Zone grise abstraite : ni corps, ni couleur de peau. La rougeur s'intensifie,
     les boutons deviennent plus nombreux et plus gros. */
  const POINTS = [[50, 42], [92, 58], [70, 30], [36, 62], [106, 36], [72, 66], [28, 40], [88, 24], [56, 76], [112, 62], [48, 22], [90, 78], [22, 54], [70, 50], [108, 48]];
  function zonePeau(largeur) {
    const rouge = svg("rect", { x: 4, y: 4, width: 132, height: 92, rx: 40, class: "rougeur" });
    const points = svg("g", { class: "points" });
    return {
      noeud: svg("svg", { viewBox: "0 0 140 100", width: largeur, height: largeur / 1.4, class: "peau", "aria-hidden": "true" },
        svg("rect", { x: 4, y: 4, width: 132, height: 92, rx: 40, class: "neutre" }), rouge, points),
      montrer(rougeur, boutons) {
        rouge.setAttribute("opacity", (rougeur || 0) * 0.17);
        points.replaceChildren(...POINTS.slice(0, (boutons || 0) * 3).map(([cx, cy]) => svg("circle", { cx, cy, r: 2.5 + boutons * 0.7 })));
      }
    };
  }
  const vignette = (rougeur, boutons) => { const z = zonePeau(36); z.montrer(rougeur, boutons); return z.noeud; };

  /* Visage de bébé : bouche ouverte (a encore faim) ou yeux fermés et sourire (repu). */
  function bebe(repu) {
    const yeux = repu ? [svg("path", { d: "M10 19q3 3 6 0M24 19q3 3 6 0" })]
      : [svg("circle", { cx: 13, cy: 19, r: 1.6, class: "plein" }), svg("circle", { cx: 27, cy: 19, r: 1.6, class: "plein" })];
    return svg("svg", { viewBox: "0 0 40 40", width: 40, height: 40, class: "bebe", "aria-hidden": "true" },
      svg("circle", { cx: 20, cy: 21, r: 16 }), svg("path", { d: "M20 5q-1-5 4-3" }), ...yeux,
      repu ? svg("path", { d: "M14 26q6 6 12 0" }) : svg("ellipse", { cx: 20, cy: 28, rx: 3, ry: 4, class: "plein" }));
  }

  /* Biberon gradué : le lait restant est plein, le lait bu est en clair. */
  function dessinBiberon() {
    const id = R.nouvelId("clip");
    const HAUT = 76, BAS = 192, corps = { x: 14, y: 54, width: 82, height: 140, rx: 16 };
    const bu = svg("rect", { x: 14, width: 82, class: "lait-bu" });
    const reste = svg("rect", { x: 14, width: 82, class: "lait-reste" });
    const traits = svg("g", { class: "traits" });
    const noeud = svg("svg", { viewBox: "0 0 110 200", class: "biberon", "aria-hidden": "true" },
      svg("clipPath", { id }, svg("rect", corps)),
      svg("path", { d: "M38 38q0-10 9-14q1-14 8-16q7 2 8 16q9 4 9 14Z", class: "tetine" }),
      svg("rect", { x: 26, y: 38, width: 58, height: 15, rx: 4, class: "bague" }),
      svg("g", { "clip-path": "url(#" + id + ")" }, bu, reste), svg("rect", Object.assign({ class: "corps" }, corps)), traits);
    const y = (ml, max) => BAS - (BAS - HAUT) * Math.min(ml, max) / max;
    return {
      noeud,
      montrer(prepare, restant, e) {
        const yp = y(prepare, e.max), yr = y(Math.min(restant, prepare), e.max);
        bu.setAttribute("y", yp); bu.setAttribute("height", yr - yp);
        reste.setAttribute("y", yr); reste.setAttribute("height", restant > 0 ? 200 - yr : 0);
        if (restant <= 0) bu.setAttribute("height", prepare > 0 ? 200 - yp : 0);
        traits.replaceChildren();
        for (let ml = e.trait; ml <= e.max; ml += e.trait) {
          const t = svg("text", { x: 90, y: y(ml, e.max) + 4, "text-anchor": "end" });
          t.textContent = String(ml);
          traits.append(svg("path", { d: "M16 " + y(ml, e.max) + "h22" }), t);
        }
      }
    };
  }

  const coche = (libelle, valeur) => {
    const c = el("input", { type: "checkbox", checked: !!valeur });
    return { noeud: el("label", { className: "coche" }, c, el("span", {}, libelle)), lire: () => c.checked, ecrire: (v) => { c.checked = v; } };
  };

  /* Le lait non choisi est grisé, mais un appui suffit pour basculer. */
  function choixLait(valeur, auChangement) {
    const c = choix("Lait", Object.entries({ maternel: "Maternel", artificiel: "Artificiel (poudre)" }), valeur, auChangement);
    c.noeud.classList.add("exclusif");
    return c;
  }

  /* Durée facultative avec un curseur. Le nombre, au-dessous, accepte la minute exacte et les durées plus longues.
     Zéro ou vide -> null ; une saisie illisible reste NaN, pour que les règles la refusent. */
  function jaugeMinutes(libelle, valeur, { pas, max, reperes }, auChangement) {
    const m = nombre(libelle, valeur, pas, () => { montrer(); if (auChangement) auChangement(); }, true);
    const duree = el("strong", {}), effacer = lien("Effacer", () => { m.ecrire(null); montrer(); if (auChangement) auChangement(); });
    const curseur = m.noeud.querySelector(".curseur");
    const montrer = () => {
      const v = m.lire();
      m.echelle({ pas, max });
      const lu = v ? R.duree(v * 60000) : v === null || v === 0 ? "Non notée" : "À vérifier";
      duree.textContent = lu;
      curseur.setAttribute("aria-valuetext", lu);
      curseur.classList.toggle("vide", !v);
      effacer.hidden = !v && !Number.isNaN(v);
    };
    montrer();
    m.noeud.classList.add("duree");
    curseur.after(el("div", { className: "reperes", "aria-hidden": "true" }, reperes.map((t) => el("span", {}, t))));
    m.noeud.firstChild.after(el("div", { className: "etat" }, duree, effacer));
    return { noeud: m.noeud, lire: () => m.lire() === 0 ? null : m.lire(), ecrire(v) { m.ecrire(v); montrer(); } };
  }

  /* Une personne qui tient un bébé contre elle : des formes simples, sans détail du corps.
     « gauche » et « droit » suivent l'écran, comme les colonnes. Avec les deux seins, un bébé de chaque côté ; le second est plus clair. */
  const BEBE_PORTE = [["path", { d: "M66 75L40 90", "stroke-width": 23 }], ["circle", { cx: 77, cy: 60, r: 12 }]];
  const BEBE_DEBOUT = [["path", { d: "M76 76L68 98", "stroke-width": 18 }], ["circle", { cx: 80, cy: 60, r: 11 }]];
  const BEBE_CENTRE = [["path", { d: "M55 78V98", "stroke-width": 25 }], ["circle", { cx: 55, cy: 60, r: 12 }]];
  function scenesTetee(cote, premier) {
    const formes = (liste, aGauche, second) => svg("g", Object.assign({ class: "enfant-porte" + (second ? " second" : "") }, aGauche && { transform: "translate(110 0) scale(-1 1)" }), ...liste.map(([t, a]) => svg(t, a)));
    return [svg("circle", { cx: 55, cy: 20, r: 16, class: "adulte" }),
      svg("path", { d: "M55 40C31 40 18 58 18 84v20q0 14 14 14h46q14 0 14-14V84C92 58 79 40 55 40Z", class: "adulte" }),
      ...(cote === "deux" ? [formes(BEBE_DEBOUT, true, premier === "droit"), formes(BEBE_DEBOUT, false, premier === "gauche")]
        : cote ? [formes(BEBE_PORTE, cote === "gauche")] : [formes(BEBE_CENTRE)])];
  }
  function dessinTetee() {
    const noeud = svg("svg", { viewBox: "0 0 110 122", class: "allaite", "aria-hidden": "true" });
    return { noeud, montrer: (cote, premier) => noeud.replaceChildren(...scenesTetee(cote, premier)) };
  }

  /* Marques déjà notées, pour les proposer pendant la frappe. La liste part vide. */
  const marquesConnues = () => [...new Map(R.vivants(doc.evenements).filter((e) => e.type === "biberon" && e.details.marque)
    .map((e) => [e.details.marque.toLocaleLowerCase("fr"), e.details.marque])).values()].sort((a, b) => a.localeCompare(b, "fr"));

  /* Un biberon : son lait, sa marque si c'est de la poudre, sa quantité et son reste. « suite » distingue les libellés du second. */
  function unBiberon(enfant, source, laitPropose, suite, auChangement) {
    const d = source ? source.details : {};
    const bu = el("p", { className: "bu" });
    const dessin = dessinBiberon();
    const calcul = () => {
      const p = prepare.lire(), r = reste.lire();
      const e = R.echelleBiberon(enfant, source ? source.debut : new Date(), p || 0);
      prepare.echelle(e); reste.echelle(e);
      dessin.montrer(p || 0, r || 0, e);
      const ok = p && !Number.isNaN(r) && (r || 0) <= p;
      bu.textContent = ok ? "Bu : " + R.mlBus(p, r || 0) + " ml" + (lait.lire() ? " de " + LAITS[lait.lire()] : "") : "Bu : –";
      auChangement();
    };
    const prepare = nombre("Préparé" + suite + " (ml)", source ? d.mlProposes : null, 10, calcul, true);
    const reste = nombre("Reste dans le biberon" + suite + " (ml)", source ? d.mlProposes - d.mlBus : 0, 10, calcul, true);
    const lait = choixLait(source ? nomDe(LAITS, d.lait) && d.lait : laitPropose, () => { montrerLait(); calcul(); });
    const derniereMarque = R.dernier(doc.evenements, enfant.id, (e) => e.type === "biberon" && e.details.lait === "artificiel" && !!e.details.marque);
    const marque = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: (source ? d.marque : vu("marque") && derniereMarque && derniereMarque.details.marque) || "" });
    const liste = el("datalist", { id: R.nouvelId("marques") }, marquesConnues().map((m) => el("option", { value: m })));
    marque.setAttribute("list", liste.id);
    const zoneMarque = el("div", {}, champ("Marque de lait" + suite + " (facultatif)", marque), liste);
    const montrerLait = () => { zoneMarque.hidden = lait.lire() !== "artificiel" || !vu("marque"); };
    return {
      choixDuLait: el("div", { className: "pile" }, lait.noeud, zoneMarque),
      noeud: el("div", { className: "avec-biberon" }, dessin.noeud, el("div", { className: "pile" }, prepare.noeud, reste.noeud, bu)),
      prepare, reste, lait, marque, demarrer() { montrerLait(); calcul(); },
      /* À zéro, seule la quantité est demandée : la tétée reste visible à l'écran. */
      deplier(oui) { for (const n of [reste.noeud, bu]) n.hidden = !oui; },
      /* Vide ou zéro : pas de biberon. Une saisie illisible compte, pour que l'erreur s'affiche. */
      actif: () => prepare.lire() !== null && prepare.lire() !== 0,
      vider() { prepare.ecrire(null); reste.ecrire(0); calcul(); },
      copier(autre, avecLait) { autre.prepare.ecrire(prepare.lire()); autre.reste.ecrire(reste.lire()); if (avecLait) autre.lait.ecrire(lait.lire()); if (!autre.marque.value) autre.marque.value = marque.value; autre.demarrer(); },
      lire() { const p = prepare.lire(); return { type: "biberon", details: { lait: lait.lire() || null, marque: lait.lire() === "artificiel" ? marque.value.trim() || null : null, mlProposes: p, mlBus: R.mlBus(p, reste.lire() ?? 0) } }; }
    };
  }

  /* Détails d'un repas pour un enfant, par étapes : Biberon ou Tétée, puis seulement les choix utiles.
     Les deux ensemble, ou un second biberon, demandent un geste de plus. Seul ce qui est affiché est enregistré. */
  function detailsRepas(enfant, existant) {
    const parties = existant ? R.repasEntier(doc.evenements, existant) : [];
    const bibs = parties.filter((e) => e.type === "biberon"), sein = parties.find((e) => e.type === "allaitement");
    const dernierBib = R.dernier(doc.evenements, enfant.id, (e) => e.type === "biberon");
    const propose = R.repasPropose(enfant, responsable().allaite, R.dernier(doc.evenements, enfant.id, R.estRepas), dernierBib);
    const autreLait = (l) => l === "maternel" ? "artificiel" : "maternel";
    const t = sein ? sein.details : {};
    /* Un seul des deux est suivi : il est choisi d'avance. Un enfant noté « non allaité » garde le biberon. */
    const sansBiberon = !vu("biberon") && !bibs.length && enfant.allaite !== false;
    const regle = existant ? null : sansBiberon ? "allaitement" : !vu("tetee") ? "biberon" : R.repasRegle(enfant, responsable().allaite);
    let pret = false, avecBiberon = bibs.length > 0 || regle === "biberon", avecTetee = !!sein || regle === "allaitement", second = bibs.length > 1;
    const suivre = () => { if (pret) actualiser(); };

    const un = unBiberon(enfant, bibs[0], propose.lait, "", suivre);
    const deux = unBiberon(enfant, bibs[1], autreLait(bibs[0] ? bibs[0].details.lait : propose.lait), ", 2e biberon", suivre);
    /* On choisit d'abord le sein, un seul ou les deux. Sa durée et son appréciation s'affichent alors, toutes deux facultatives. */
    /* L'ordre des seins se note tout seul quand on les touche l'un après l'autre. Une ancienne tétée sans ordre reste sans ordre. */
    const noterOrdre = () => {
      const g = gauche.choisi(), d = droite.choisi();
      premier.ecrire(g && d ? dejaLa || "" : "");
      dejaLa = g !== d ? (g ? "gauche" : "droit") : null;
    };
    const cote = (nom, choisi, min, note) => {
      const c = el("input", { type: "checkbox", checked: !!(choisi || min), onchange: () => { if (!c.checked) { temps.ecrire(null); qualite.ecrire(""); } montrer(); noterOrdre(); suivre(); } });
      const rang = el("span", { className: "rang-sein", hidden: true });
      const temps = jaugeMinutes("Durée, " + nom.toLowerCase() + " (min, facultatif)", min ?? null, { pas: 1, max: 45, reperes: ["0", "15", "30", "45 min"] }, suivre);
      const qualite = choix("Tétée, " + nom.toLowerCase() + " (facultatif)", [["", "Non noté"], ...R.QUALITES.map((q) => [q, q[0].toUpperCase() + q.slice(1)])], note || "", suivre);
      /* Sous chaque sein la place est étroite : le nom du côté n'est pas répété à l'écran, mais il reste lu à voix haute. */
      qualite.noeud.setAttribute("aria-label", "Tétée, " + nom.toLowerCase() + " (facultatif)");
      qualite.noeud.firstChild.textContent = "Tétée";
      temps.noeud.firstChild.textContent = "Durée";
      const zone = el("div", { className: "pile un-sein" }, qualite.noeud, temps.noeud);
      const montrer = () => { zone.style.visibility = c.checked ? "visible" : "hidden"; };
      montrer();
      return { bouton: el("label", {}, c, el("span", {}, nom, rang)), rang, zone, choisi: () => c.checked, lire: temps.lire, qualite: () => qualite.lire() || null,
        copier(o) { c.checked = o.choisi(); temps.ecrire(o.lire()); qualite.ecrire(o.qualite() || ""); montrer(); } };
    };
    const gauche = cote("Sein gauche", t.seinGauche, t.minGauche, t.qualiteGauche), droite = cote("Sein droit", t.seinDroit, t.minDroite, t.qualiteDroite);
    let dejaLa = gauche.choisi() !== droite.choisi() ? (gauche.choisi() ? "gauche" : "droit") : null;
    const premier = choix("Commencé par (facultatif)", [["", "Non noté"], ["gauche", "Gauche"], ["droit", "Droit"]], t.premierSein || "", () => suivre());
    const dessin = dessinTetee();
    const minutes = el("strong", {}), total = el("p", { className: "total-tetee", role: "status" }, el("span", { className: "doux" }, "Total"), " ", minutes);
    /* Jusqu'à 0.20.0, une seule jauge valait pour toute la tétée : elle ne sert plus qu'à relire et corriger ces saisies. */
    const ressenti = jauge("A tété, pour toute la tétée (ancienne jauge)", t.quantiteTetee, bebe(false), bebe(true), { auChangement: suivre });
    /* Une ancienne tétée notée sans aucun détail reste valable. */
    const sansDetail = !!sein && !gauche.choisi() && !droite.choisi() && ressenti.lire() === null;
    const teteeActive = () => sansDetail || gauche.choisi() || droite.choisi() || ressenti.lire() !== null;
    /* Enfant noté « non allaité » : la tétée n'est plus proposée, sauf pour corriger une ancienne saisie. */
    const sansTetee = (enfant.allaite === false || !vu("tetee")) && !sein;

    const rappel = !existant && dernierBib && bouton(dernierBib.details.mlProposes + " ml, comme la dernière fois", () => { un.prepare.ecrire(dernierBib.details.mlProposes); un.demarrer(); });
    const plusSecond = bouton("Ajouter un second biberon", () => { second = true; deux.lait.ecrire(autreLait(un.lait.lire())); deux.demarrer(); actualiser(); });
    const moinsSecond = lien("Retirer le second biberon", () => { second = false; deux.vider(); });
    const zoneDeux = el("div", { className: "pile second-biberon" }, el("strong", {}, "Second biberon"), deux.choixDuLait, deux.noeud, moinsSecond);
    const graduation = el("p", { className: "doux" }, "La graduation suit la taille des biberons selon l'âge. Ce n'est pas une quantité conseillée.");
    const fB = el("div", { className: "pile partie", role: "group", "aria-label": "Biberon" }, sansTetee && el("strong", {}, "Biberon"), un.choixDuLait, rappel, un.noeud, plusSecond, zoneDeux, graduation);
    const infosSeins = el("div", { className: "infos-seins" }, gauche.zone, droite.zone, el("p", { className: "doux" }, "Facultatif : laisse « Non noté » si tu ne sais pas."));
    const fT = el("div", { className: "pile partie", role: "group", "aria-label": "Tétée" },
      /* Le sein gauche à gauche, le droit à droite, le dessin et le total au milieu. */
      el("div", { className: "choix seins", role: "group", "aria-label": "Quel sein ? Un seul ou les deux" }, gauche.bouton, el("div", {}, dessin.noeud, total), droite.bouton),
      premier.noeud, infosSeins, ressenti.lire() !== null && ressenti.noeud);
    /* Toucher un type ne garde que lui. « Ajouter aussi » affiche l'autre en plus. */
    const garder = (b) => () => { avecBiberon = b; avecTetee = !b; actualiser(); };
    const boutonB = el("button", { type: "button", className: "puce-logo", onclick: garder(true) }, logo("biberon", 30), "Biberon");
    const boutonT = el("button", { type: "button", className: "puce-logo", onclick: garder(false) }, logo("tetee", 30), "Tétée");
    const aussi = lien("", () => { avecBiberon = avecTetee = true; actualiser(); });
    const rot = choix("Rot (facultatif)", [["", "Non noté"], ["oui", "Fait"], ["non", "Pas de rot"]], (parties.map((e) => e.details.rot).find(Boolean)) || "");
    rot.noeud.hidden = !vu("rot");
    const regurgite = coche("A régurgité", parties.some((e) => e.details.regurgite));
    const suite = el("div", { className: "pile" }, rot.noeud, regurgite.noeud);

    const actualiser = () => {
      boutonB.setAttribute("aria-pressed", String(avecBiberon));
      boutonT.setAttribute("aria-pressed", String(avecTetee));
      fB.hidden = !avecBiberon;
      fT.hidden = !avecTetee;
      const somme = R.totalTetee({ minGauche: gauche.lire(), minDroite: droite.lire() });
      /* Le total garde sa place dès que les deux seins sont choisis : rien ne bouge sous le doigt pendant le réglage. */
      total.hidden = !gauche.choisi() || !droite.choisi();
      minutes.textContent = somme ? R.duree(somme * 60000) : "–";
      const deux = gauche.choisi() && droite.choisi(), ordre = deux ? premier.lire() : "";
      premier.noeud.hidden = !deux;
      dessin.montrer(deux ? "deux" : gauche.choisi() ? "gauche" : droite.choisi() ? "droit" : null, ordre);
      for (const [c, nom] of [[gauche, "gauche"], [droite, "droit"]]) { c.rang.hidden = !ordre; c.rang.textContent = ordre === nom ? "1" : "2"; }
      infosSeins.hidden = !gauche.choisi() && !droite.choisi();
      suite.hidden = !avecBiberon && !avecTetee;
      aussi.hidden = sansTetee || sansBiberon || avecBiberon === avecTetee;
      aussi.textContent = avecBiberon ? "Ajouter aussi une tétée" : "Ajouter aussi un biberon";
      if (rappel) rappel.hidden = un.actif();
      un.deplier(un.actif());
      graduation.hidden = !un.actif();
      plusSecond.hidden = second || !un.actif();
      zoneDeux.hidden = !second;
    };

    un.demarrer(); deux.demarrer();
    pret = true;
    actualiser();
    return {
      sources: parties,
      note: parties.map((e) => e.note).filter(Boolean).join(" ; "),
      noeud: el("div", { className: "pile" }, !sansTetee && !sansBiberon && el("div", { className: "types-repas", role: "group", "aria-label": "Quel repas ?" }, boutonB, boutonT), fT, fB, aussi, suite),
      /* Un enfant non allaité garde son lait et ne reçoit pas de tétée : on ne lui copie que les quantités. */
      copierVers(autre) { autre.recevoir({ un, deux, second, avecBiberon, avecTetee, gauche, droite, premier }); },
      recevoir(o) {
        second = o.second;
        if (!sansTetee && !sansBiberon) { avecBiberon = o.avecBiberon; avecTetee = o.avecTetee; }
        /* Le lait réglé dans la fiche de l'enfant et sa marque ne sont pas remplacés. */
        const avecLait = !sansTetee && !enfant.laitDefaut;
        o.un.copier(un, avecLait); o.deux.copier(deux, avecLait);
        if (!sansTetee) {
          gauche.copier(o.gauche); droite.copier(o.droite); premier.ecrire(o.premier.lire());
          dejaLa = gauche.choisi() !== droite.choisi() ? (gauche.choisi() ? "gauche" : "droit") : null;
        }
        actualiser();
      },
      lire() {
        const lus = [];
        if (avecTetee && teteeActive()) lus.push({ type: "allaitement", details: { seinGauche: gauche.choisi(), seinDroit: droite.choisi(), minGauche: gauche.lire(), minDroite: droite.lire(), qualiteGauche: gauche.qualite(), qualiteDroite: droite.qualite(), premierSein: gauche.choisi() && droite.choisi() ? premier.lire() || null : null, quantiteTetee: ressenti.lire() } });
        if (avecBiberon && un.actif()) lus.push(un.lire());
        if (avecBiberon && second && deux.actif()) lus.push(deux.lire());
        const fin = ", ou décoche cet enfant en haut.";
        if (!avecBiberon && !avecTetee) throw new Error("Choisis Biberon ou Tétée" + fin);
        if (avecBiberon && !un.actif()) throw new Error("Indique la quantité préparée" + (avecTetee ? ", ou touche « Tétée » pour ne garder qu'elle." : fin));
        if (avecTetee && !teteeActive()) throw new Error("Choisis un sein" + (avecBiberon ? ", ou touche « Biberon » pour ne garder que lui." : fin));
        /* Le rot et la régurgitation valent pour le repas : ils ne se notent qu'une fois. */
        lus.forEach((l, i) => Object.assign(l.details, i === lus.length - 1 ? { rot: rot.lire() || null, regurgite: regurgite.lire() } : { rot: null, regurgite: false }));
        return lus;
      }
    };
  }

  function detailsCouche(enfant, existant) {
    const d = existant ? existant.details : {};
    /* Ce qui n'est pas suivi garde sa valeur quand on corrige, sans être montré. */
    const urine = coche("Urine", existant ? d.urine : vu("pipi"));
    const quantite = jauge("Quantité d'urine (facultatif)", d.quantiteUrine, goutte(16), goutte(38));
    const selles = coche("Selles", existant ? d.selles : !vu("pipi"));
    const quantiteSelles = jauge("Quantité de selles (facultatif)", d.quantiteSelles, caca(16), caca(38));
    const aspect = choix("Aspect des selles", [["", "Non précisé"], ["liquide", "Liquide"], ["molle", "Molle"], ["dure", "Dure"]], d.aspect || "");
    const zone = zonePeau(140);
    const vus = {};
    const suivre = (cle) => (v) => { vus[cle] = v; zone.montrer(vus.rougeur, vus.boutons); };
    const rougeur = jauge("Rougeur", d.posterieurRougeur, vignette(0, 0), vignette(5, 0), { min: 0, noms: ROUGEURS, auChangement: suivre("rougeur") });
    const boutons = jauge("Boutons", d.posterieurBoutons, vignette(0, 1), vignette(0, 5), { min: 0, noms: BOUTONS, auChangement: suivre("boutons") });
    const posterieur = el("details", { open: [d.posterieurRougeur, d.posterieurBoutons].some((n) => n !== undefined && n !== null) },
      el("summary", {}, "Aspect du postérieur (facultatif)"),
      el("div", { className: "pile" }, el("div", { className: "apercu" }, zone.noeud), rougeur.noeud, boutons.noeud,
        el("p", { className: "doux" }, "Tu notes ce que tu vois. L'app ne pose aucun diagnostic : en cas de doute, demande un avis médical.")));
    const voir = () => { aspect.noeud.hidden = quantiteSelles.noeud.hidden = !selles.lire() || !vu("caca"); quantite.noeud.hidden = !urine.lire() || !vu("pipi"); };
    urine.noeud.hidden = !vu("pipi"); selles.noeud.hidden = !vu("caca"); posterieur.hidden = !vu("peau");
    urine.noeud.addEventListener("change", voir);
    selles.noeud.addEventListener("change", voir);
    voir();
    const champs = { urine, quantite, selles, quantiteSelles, aspect };
    return {
      noeud: el("div", { className: "pile" }, urine.noeud, quantite.noeud, selles.noeud, quantiteSelles.noeud, aspect.noeud, posterieur),
      champs, actualiser: voir,
      copierVers(autre) { for (const k in champs) autre.champs[k].ecrire(champs[k].lire()); autre.actualiser(); },
      lire: () => ({ type: "couche", details: { urine: urine.lire(), quantiteUrine: urine.lire() ? quantite.lire() : null, selles: selles.lire(), quantiteSelles: selles.lire() ? quantiteSelles.lire() : null, aspect: selles.lire() ? aspect.lire() || null : null,
        posterieurRougeur: rougeur.lire(), posterieurBoutons: boutons.lire() } })
    };
  }

  const PERIODES = { sieste: "Sieste", nuit: "Nuit", endormi: "Endormi" };
  const LIEUX = { lit: "Lit", voiture: "Voiture", poussette: "Poussette", bras: "Bras" };
  const HUMEURS = { calme: "Calme", agite: "Agité", pleurs: "En pleurs" };
  const REVEILS = { calme: "Calme", souriant: "Souriant", agite: "Agité", pleurs: "En pleurs" };
  const nomDe = (table, cle) => Object.hasOwn(table, cle || "") ? table[cle] : "";
  const facultatif = (table) => [["", "Non précisé"], ...Object.entries(table)];

  /* Tout est facultatif et replié, pour ne pas ralentir la saisie. */
  function detailsSommeil(enfant, existant, deplie) {
    const d = existant ? existant.details : {};
    /* La qualité du réveil n'apparaît qu'une fois le réveil noté. */
    const reveille = !!(existant && existant.fin);
    const champs = {
      lieu: choix("Où", facultatif(LIEUX), nomDe(LIEUX, d.lieu) && d.lieu),
      endormissement: choix("Endormissement", facultatif(HUMEURS), nomDe(HUMEURS, d.endormissement) && d.endormissement),
      reveil: choix("Réveil", facultatif(REVEILS), nomDe(REVEILS, d.reveil) && d.reveil)
    };
    return {
      noeud: el("details", { open: !!(deplie || d.lieu || d.endormissement || d.reveil) }, el("summary", {}, "Préciser (facultatif)"),
        el("div", { className: "pile" }, (reveille ? [champs.reveil, champs.endormissement, champs.lieu] : [champs.endormissement, champs.lieu]).map((c) => c.noeud))),
      champs, actualiser() {},
      copierVers(autre) { for (const k in champs) autre.champs[k].ecrire(champs[k].lire()); autre.noeud.open = true; },
      lire: () => ({ type: "sommeil", details: { lieu: champs.lieu.lire() || null, endormissement: champs.endormissement.lire() || null, reveil: champs.reveil.lire() || null } })
    };
  }

  /* Nombre à virgule : « 37,4 » ou « 37.4 ». Vide -> null, illisible -> NaN. */
  const lireDecimal = (texte) => { const t = texte.trim().replace(",", "."); return t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
  const virgule = (n) => String(n).replace(".", ",");
  const degres = (n) => n.toFixed(1).replace(".", ",") + " °C";

  const METHODES = { rectale: "Rectale", aisselle: "Aisselle", oreille: "Oreille", front: "Front" };
  function detailsPot(existant) {
    const d = existant && existant.type === "pot" ? existant.details : { urine: vu("pipi"), selles: !vu("pipi") };
    const urine = coche("Urine", d.urine), selles = coche("Selles", d.selles);
    urine.noeud.hidden = !vu("pipi"); selles.noeud.hidden = !vu("caca");
    return { champs: { urine, selles }, noeud: el("div", { className: "pile" }, urine.noeud, selles.noeud, el("p", { className: "doux" }, "Décoche tout pour noter un essai sans résultat.")),
      lire: () => ({ type: "pot", details: { urine: urine.lire(), selles: selles.lire() } }) };
  }
  /* Le petit pot n'apparaît que si on l'a ajouté dans les réglages de l'enfant, ou pour corriger une ancienne saisie. */
  function detailsCouchePot(enfant, existant) {
    const couche = detailsCouche(enfant, existant && existant.type === "couche" ? existant : null);
    if (!["pot", "jour"].includes(enfant.proprete) && !(existant && existant.type === "pot")) return couche;
    const derniere = R.dernier(doc.evenements, enfant.id, (e) => e.type === "couche" || e.type === "pot");
    let type = existant ? existant.type : enfant.proprete === "jour" ? (R.estLaNuit(enfant, new Date()) ? "couche" : "pot") : derniere ? derniere.type : "couche";
    const pot = detailsPot(existant);
    const boutons = [["couche", "lange", "Couche"], ["pot", "pot", "Petit pot"]].map(([t, l, nom]) => [t, el("button", { type: "button", className: "puce-logo", onclick: () => { type = t; suivre(); } }, logo(l, 28), nom)]);
    const suivre = () => { for (const [t, b] of boutons) b.setAttribute("aria-pressed", String(t === type)); couche.noeud.hidden = type !== "couche"; pot.noeud.hidden = type !== "pot"; };
    suivre();
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "types-repas", role: "group", "aria-label": "Où ?" }, boutons.map(([, b]) => b)), couche.noeud, pot.noeud),
      champs: couche.champs, actualiser: couche.actualiser, pot, poserType(t) { type = t; suivre(); },
      copierVers(autre) {
        /* Une couche se recopie vers tous. Un petit pot, seulement vers un enfant qui l'utilise. */
        if (type === "couche") { couche.copierVers(autre); if (autre.pot) autre.poserType("couche"); }
        else if (autre.pot) { for (const k in pot.champs) autre.pot.champs[k].ecrire(pot.champs[k].lire()); autre.poserType("pot"); }
      },
      lire: () => (type === "couche" ? couche : pot).lire()
    };
  }
  function detailsTemperature(enfant, existant) {
    const d = existant ? existant.details : {};
    const entree = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", "aria-label": "Température (°C)", value: existant ? virgule(d.valeur) : "", oninput: () => suivre() });
    const curseur = el("input", { type: "range", className: "curseur", min: "35", max: "42", step: "0.1", "aria-label": "Température : curseur" });
    const suivre = () => {
      const v = lireDecimal(entree.value);
      curseur.classList.toggle("vide", !v);
      curseur.value = String(v || 37);
      curseur.setAttribute("aria-valuetext", v ? degres(v) : "Non précisé");
    };
    const poser = (v) => { entree.value = v.toFixed(1).replace(".", ","); suivre(); };
    const bouger = (sens) => { const v = lireDecimal(entree.value); poser(v ? Math.max(0, v + sens * 0.1) : 37); };
    curseur.addEventListener("input", () => poser(Number(curseur.value)));
    suivre();
    const methode = choix("Mesure (facultatif)", facultatif(METHODES), nomDe(METHODES, d.methode) && d.methode);
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "champ" }, el("span", {}, "Température (°C)"), el("div", { className: "pas" },
        el("button", { type: "button", "aria-label": "Température : moins", onclick: () => bouger(-1) }, "−"), entree,
        el("button", { type: "button", "aria-label": "Température : plus", onclick: () => bouger(1) }, "+")),
      el("div", { className: "glissiere" }, logo("temperature", 26), curseur)), methode.noeud),
      lire: () => ({ type: "temperature", details: { valeur: lireDecimal(entree.value), methode: methode.lire() || null } })
    };
  }

  const UNITES = ["ml", "mg", "gouttes", "dose", "sachet", "suppositoire", "UI"];
  const texteDose = (d) => d.dose === null || d.dose === undefined ? "dose non notée" : virgule(d.dose) + " " + d.unite;
  const GENRES = { medicament: "Médicament", soin: "Soin" };
  /* La page Soin commence par une question commune à tous les enfants choisis. La suite dépend de la réponse. */
  function typesSoin(auChangement) {
    const offerts = [["temperature", "Température"], ["medicament", GENRES.medicament], ["soin", GENRES.soin]].filter(([cle]) => vu(cle));
    let type = offerts.length === 1 ? offerts[0][0] : null;
    const boutons = offerts.map(([cle, nom]) => [cle, el("button", { type: "button", className: "puce-logo", "aria-pressed": String(cle === type),
      onclick: () => { if (type === cle) return; type = cle; for (const [c, b] of boutons) b.setAttribute("aria-pressed", String(c === cle)); auChangement(); } }, logo(cle, 30), nom)]);
    return { noeud: el("div", { className: "types-repas" + (offerts.length > 2 ? " trois" : ""), hidden: offerts.length < 2, role: "group", "aria-label": "Que notes-tu ?" }, boutons.map(([, b]) => b)), lire: () => type };
  }
  function detailsPageSoin(enfant, existant, deplie, prerempli, types) {
    if (!types) return detailsSoin(enfant, existant, deplie, prerempli);
    const t = detailsTemperature(enfant), s = detailsSoin(enfant, null, deplie, null, types);
    const chaud = () => types.lire() === "temperature";
    return { noeud: el("div", { className: "pile" }, t.noeud, s.noeud), lire: () => (chaud() ? t : s).lire(),
      suivreType() { t.noeud.hidden = !chaud(); s.noeud.hidden = chaud(); s.suivreType(); } };
  }
  function detailsSoin(enfant, existant, deplie, prerempli, types) {
    const d = existant ? existant.details : prerempli || {};
    const liste = R.soinsPour(doc.soins, enfant.id);
    const genre = types ? { lire: types.lire, ecrire() {} } : choix("Que notes-tu ?", Object.entries(GENRES), existant ? existant.type : prerempli ? prerempli.genre : "medicament", () => suivre());
    const nom = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: d.nom || "", oninput: () => suivre() });
    const dose = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", value: d.dose ? virgule(d.dose) : "" });
    const unites = d.unite && !UNITES.includes(d.unite) ? [...UNITES, d.unite] : UNITES;
    const unite = el("select", {}, el("option", { value: "" }, "Unité"), unites.map((u) => el("option", { value: u, selected: u === d.unite }, u)));
    const zoneDose = el("div", { className: "deux-serre" }, champ("Dose donnée (facultatif)", dose), champ("Unité", unite));
    const precedent = el("p", { className: "prise", role: "status" });
    const garder = choix("Garder ce nom dans ta liste ?", [["", "Non"], ["enfant", "Pour " + enfant.prenom], ["tous", "Pour tous"]], "");
    const saisi = () => ({ genre: genre.lire(), nom: nom.value });
    const connu = () => liste.some((m) => R.memeSoin(m, saisi()));
    const puces = liste.map((m) => el("button", { type: "button", className: "bouton", onclick: () => { genre.ecrire(m.genre); nom.value = m.nom; suivre(); } }, logo(m.genre, 18), " " + m.nom));
    const suivre = () => {
      const n = nom.value.trim();
      const medicament = genre.lire() === "medicament";
      const p = n ? R.derniereFois(doc.evenements.filter((e) => !existant || e.id !== existant.id), enfant.id, genre.lire(), n) : null;
      zoneDose.hidden = !medicament;
      precedent.hidden = !n;
      precedent.classList.toggle("deja", !!p && medicament);
      precedent.textContent = p ? (medicament ? "Dernière prise pour " : "Dernière fois pour ") + enfant.prenom + " : il y a " + R.duree(Date.now() - Date.parse(p.debut)) + ", le " + new Date(p.debut).toLocaleString("fr-BE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + (medicament ? " (" + texteDose(p.details) + ")." : ".")
        : (medicament ? "Aucune autre prise notée pour " : "Pas encore noté pour ") + enfant.prenom + ".";
      garder.noeud.hidden = !n || connu() || !peutRegler();
      puces.forEach((b, i) => { b.setAttribute("aria-pressed", String(R.memeSoin(liste[i], saisi()))); b.hidden = !!types && liste[i].genre !== genre.lire(); });
      taListe.hidden = puces.every((b) => b.hidden);
    };
    const taListe = el("div", { className: "champ" }, el("span", {}, "Ta liste"), el("div", { className: "puces" }, puces));
    suivre();
    return {
      /* Un nom choisi pour un médicament ne passe pas à un soin, et l'inverse non plus. */
      suivreType() { nom.value = ""; suivre(); },
      noeud: el("div", { className: "pile" }, !prerempli && taListe,
        !prerempli && genre.noeud, champ(!prerempli && puces.length ? "Nom (choisi dans ta liste ou tapé à la main)" : "Nom", nom), precedent, zoneDose, garder.noeud),
      lire: () => {
        const type = genre.lire(), n = nom.value.trim(), v = lireDecimal(dose.value);
        return { type, details: type === "soin" ? { nom: n } : { nom: n, dose: v, unite: v === null ? null : unite.value || null },
          garder: n && !connu() && garder.lire() ? { genre: type, nom: n, enfantId: garder.lire() === "tous" ? null : enfant.id } : null };
      }
    };
  }

  /* ---------- Loisirs ---------- */

  const nomActivite = (d) => d.activite === "autre" ? d.nom : LOGOS[d.activite][0];

  /* Conseils tirés de ces deux pages, lues le 26 décembre 2026, et résumés en français.
     Avant de changer ce texte, relire les pages et changer la date. */
  const PAGE_UNICEF = "https://www.unicef.org/parenting/child-care/babies-need-humans-not-screens";
  const PAGE_OMS = "https://www.who.int/news/item/24-04-2019-to-grow-up-healthy-children-need-to-sit-less-and-play-more";
  const AVIS_ECRAN = [
    [0, "avant 2 ans, aucun temps d'écran n'est recommandé."],
    [2, "de 2 à 4 ans, pas plus d'une heure d'écran par jour."],
    [5, "ces pages ne donnent pas de durée à partir de 5 ans."]
  ];
  function avisEcran(enfants) {
    const lienWeb = (url, texte) => el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, texte);
    const parTranche = AVIS_ECRAN.map(([t, avis]) => [enfants.filter((e) => R.trancheEcran(e.dateNaissance, new Date()) === t), avis]).filter(([qui]) => qui.length);
    const sansAge = enfants.filter((e) => !e.dateNaissance);
    const noms = (qui) => new Intl.ListFormat("fr").format(qui.map((e) => e.prenom));
    return el("div", { className: "prise deja avis" }, el("strong", {}, "Attention aux écrans"),
      parTranche.map(([qui, avis]) => el("p", {}, noms(qui) + " : " + avis)),
      sansAge.length > 0 && el("p", {}, noms(sansAge) + " (âge non indiqué) : aucun écran avant 2 ans, puis pas plus d'une heure par jour de 2 à 4 ans."),
      el("p", {}, "Les écrans peuvent gêner l'attention, la gestion de la frustration et l'apprentissage des émotions sur les visages. Lire à voix haute, jouer et échanger face à face aident l'enfant."),
      el("p", {}, "Si tu utilises un écran, choisis un contenu de qualité et regarde-le avec l'enfant."),
      el("p", { className: "doux" }, "Résumé fait pour cette app, d'après ", lienWeb(PAGE_UNICEF, "une page de l'UNICEF"), " et ", lienWeb(PAGE_OMS, "une page de l'OMS"),
        " (en anglais, lues le 26 décembre 2026). Ces organisations ne sont pas liées à l'app. L'âge compte depuis la naissance."));
  }

  /* Une seule activité pour tous les enfants choisis. */
  /* ---------- Visite médicale et moments importants ---------- */

  const nombreLu = (n, decimales) => n.toLocaleString("fr-BE", { minimumFractionDigits: 0, maximumFractionDigits: decimales });
  /* [nom, unité, nombre gardé pour une unité écrite, décimales] ; le poids est gardé en grammes, les longueurs en millimètres. */
  const MESURES = { poids: ["Poids", "kg", 1000, 3], taille: ["Taille", "cm", 10, 1], crane: ["Périmètre crânien", "cm", 10, 1], pointure: ["Pointure", "", 1, 1], dents: ["Dents", "", 1, 0] };
  const mesureLue = (cle, v) => nombreLu(v / MESURES[cle][2], MESURES[cle][3]) + (MESURES[cle][1] && " " + MESURES[cle][1]);
  const TEXTES_VISITE = { oeilGauche: "Vue, œil gauche", oeilDroit: "Vue, œil droit", audition: "Audition", vaccins: "Vaccins reçus", motif: "Motif" };
  const valeurVisite = (cle, d) => MESURES[cle] ? mesureLue(cle, d[cle]) : d[cle];
  const nomVisite = (cle) => MESURES[cle] ? MESURES[cle][0] : TEXTES_VISITE[cle];
  function detailsVisite(enfant, existant) {
    const d = existant ? existant.details : {}, entrees = {}, confirmes = {};
    const avant = (cle) => R.historiqueMesure(doc.evenements, enfant.id, cle).find((e) => !existant || e.id !== existant.id && Date.parse(e.debut) <= Date.parse(existant.debut));
    const rappel = (cle) => { const e = avant(cle); return e && el("span", { className: "doux" }, "Dernière fois : " + valeurVisite(cle, e.details) + ", le " + jourCourt(e.debut)); };
    const entree = (cle) => {
      const m = MESURES[cle], note = d[cle] !== undefined && d[cle] !== null;
      entrees[cle] = el("input", m ? { type: "text", inputMode: m[3] ? "decimal" : "numeric", autocomplete: "off", value: note ? virgule(d[cle] / m[2]) : "" }
        : { type: "text", autocomplete: "off", maxLength: { oeilGauche: 20, oeilDroit: 20, vaccins: 200 }[cle] || 100, value: d[cle] || "" });
      return el("div", {}, champ(nomVisite(cle) + (m && m[1] ? " (" + m[1] + ")" : ""), entrees[cle]), rappel(cle));
    };
    const prochain = el("input", { type: "date", value: d.prochain || "" });
    const lieu = choix("Où", [["", "Chez le médecin"], ["maison", "À la maison"]], d.maison ? "maison" : "");
    /* Ce qui est en option n'apparaît que si on l'ajoute. */
    const options = [["crane", "Périmètre crânien", ["crane"]], ["vue", "Vue", ["oeilGauche", "oeilDroit"]], ["pointure", "Pointure", ["pointure"]], ["dents", "Dents", ["dents"]], ["audition", "Audition", ["audition"]],
      ["vaccins", "Vaccins", ["vaccins"]], ["motif", "Motif", ["motif"]], ["prochain", "Prochain rendez-vous", ["prochain"]]].map(([, nom, cles]) => {
      const zone = el("div", { className: cles.length > 1 ? "deux-serre" : "", hidden: !cles.some((c) => d[c] !== undefined && d[c] !== null) }, cles.map((c) => c === "prochain" ? champ(nom, prochain) : entree(c)));
      const plus = el("button", { type: "button", className: "ajout", "aria-label": "Ajouter : " + nom, hidden: !zone.hidden, onclick: () => { zone.hidden = false; plus.hidden = true; ajouts.hidden = options.every((o) => o.plus.hidden); zone.querySelector("input").focus(); } }, "+ " + nom);
      return { zone, plus };
    });
    const ajouts = el("div", { role: "group", "aria-label": "Ajouter une mesure" }, el("span", { className: "doux" }, "Ajouter, si tu veux :"), el("div", { className: "puces" }, options.map((o) => o.plus)));
    ajouts.hidden = options.every((o) => o.plus.hidden);
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "deux-serre haut" }, entree("poids"), entree("taille")), options.map((o) => o.zone), ajouts, lieu.noeud),
      lire: () => {
        const r = { maison: lieu.lire() === "maison", prochain: prochain.value || null };
        for (const cle in TEXTES_VISITE) r[cle] = entrees[cle].value.trim() || null;
        for (const cle in MESURES) {
          const v = lireDecimal(entrees[cle].value);
          if (Number.isNaN(v)) throw new Error(MESURES[cle][0] + " : écris un nombre, par exemple " + { poids: "4,25", taille: "54,5", crane: "38,5", pointure: "19", dents: "4" }[cle] + ".");
          r[cle] = v === null ? null : MESURES[cle][3] ? Math.round(v * MESURES[cle][2] * (cle === "pointure" ? 2 : 1)) / (cle === "pointure" ? 2 : 1) : v;
        }
        /* Les bornes d'abord, puis un doute, que la personne lève en enregistrant une seconde fois. */
        const erreur = R.erreurEvenement({ type: "visite", debut: R.versIso(new Date()), fin: null, note: "x", details: r });
        if (erreur) throw new Error(erreur);
        for (const cle of ["poids", "taille", "crane"]) {
          const e = r[cle] !== null && avant(cle);
          if (e && R.ecartEtonnant(cle, e.details[cle], r[cle]) && confirmes[cle] !== r[cle]) {
            confirmes[cle] = r[cle];
            throw new Error(MESURES[cle][0] + " : " + mesureLue(cle, r[cle]) + ", alors que la dernière fois c'était " + mesureLue(cle, e.details[cle]) + ". Vérifie la frappe. Si c'est juste, touche encore « Enregistrer ».");
          }
        }
        return { type: "visite", details: r };
      }
    };
  }
  /* L'évolution : les valeurs notées, avec l'écart depuis la fois d'avant. Aucune courbe de référence, aucun avis. */
  function ouvrirEvolution(enfant) {
    const cles = [...Object.keys(MESURES), ...Object.keys(TEXTES_VISITE)], etapes = vu("etape") ? R.etapesDe(doc.evenements, enfant.id) : [];
    const rang = (e, valeur, suite) => el("button", { type: "button", className: "ligne-courte dates", onclick: () => corriger(e) }, el("time", {}, jourCourt(e.debut)), el("span", {}, el("strong", {}, valeur), suite && " ", suite && el("span", { className: "doux" }, suite)));
    ouvrirDetail("Grandir : " + enfant.prenom, el("div", { className: "pile" },
      etapes.length > 0 && el("section", {}, el("h2", {}, "Moments importants"), etapes.map((e) => rang(e, nomEtape(e), e.note))),
      vu("visite") && cles.map((cle) => {
        const l = R.historiqueMesure(doc.evenements, enfant.id, cle);
        const ecart = (i) => { if (!MESURES[cle] || !l[i + 1]) return ""; const n = l[i].details[cle] - l[i + 1].details[cle]; return n === 0 ? "pareil" : (n > 0 ? "+" : "−") + (cle === "poids" ? nombreLu(Math.abs(n), 0) + " g" : mesureLue(cle, Math.abs(n))); };
        return l.length > 0 && el("section", {}, el("h2", {}, nomVisite(cle)), l.map((e, i) => rang(e, valeurVisite(cle, e.details), ecart(i))));
      }),
      el("p", { className: "doux" }, "Touche une ligne pour la corriger. L'app montre ce que tu as noté, sans courbe de référence ni avis médical. Chaque enfant avance à son rythme.")));
  }

  const ETAPES = {
    sourire: ["Premier sourire", "joyeux"], rire: ["Premier rire", "rit"],
    retourne: ["Se retourne", [["path", { d: "M5 12a7 7 0 1 1 2.5 5.4M1.8 9.5L5 12.6l3.2-3", class: "trace" }]]],
    assis: ["Premier assis", [["circle", { cx: 9, cy: 5, r: 3, class: "trace" }], ["path", { d: "M9 9v8h8v4", class: "trace" }]]],
    quatrepattes: ["Quatre pattes", [["circle", { cx: 19, cy: 8.5, r: 2.8, class: "trace" }], ["path", { d: "M16 11.5H6v8M14 11.5v8", class: "trace" }]]],
    debout: ["Premier debout", [["circle", { cx: 12, cy: 4.5, r: 3, class: "trace" }], ["path", { d: "M12 8v7l-3 7M12 15l3 7M7 11h10", class: "trace" }]]],
    pas: ["Premier pas", [["circle", { cx: 13, cy: 4, r: 2.8, class: "trace" }], ["path", { d: "M12.5 7.500l-1.5 7 4 3v4M11 14.500l-4.5 6M6.5 11.500l5.5-2.5 5 3.5", class: "trace" }]]],
    mot: ["Premier mot", "histoire"],
    dent: ["Première dent", [["path", { d: "M6 4q3-1.5 6 0 3-1.5 6 0 2.5 3 0 8-1 3-1.5 8-2 1-3-5-.5-2-1.5-2t-1.5 2q-1 6-3 5-.5-5-1.5-8-2.5-5 0-8Z", class: "trace" }]]],
    repas: ["Premier repas solide", [["ellipse", { cx: 8, cy: 7.5, rx: 4, ry: 5, transform: "rotate(-35 8 7.5)" }], ["path", { d: "M10.5 11.500L19 21", class: "trace" }]]],
    nuit: ["Première nuit complète", "sommeil"],
    coiffeur: ["Premier coiffeur", [["circle", { cx: 6.5, cy: 18, r: 3, class: "trace" }], ["circle", { cx: 17.5, cy: 18, r: 3, class: "trace" }], ["path", { d: "M8.2 15.500L16.5 3M15.8 15.500L7.5 3", class: "trace" }]]],
    baignade: ["Première baignade", [["circle", { cx: 12, cy: 6, r: 3, class: "trace" }], ["path", { d: "M2 14.500q2.5-3 5 0t5 0 5 0 5 0M2 20q2.5-3 5 0t5 0 5 0 5 0", class: "trace" }]]],
    creche: ["Premier jour de crèche", [["path", { d: "M2.5 11.500L12 4l9.5 7.500M5 10v10.500h14V10M10 20v-5.500h4V20", class: "trace" }]]],
    autre: ["Autre", "autre"]
  };
  const dessinEtape = (cle, t) => { const x = ETAPES[cle][1]; if (typeof x === "string") return logo(x, t); const n = dessin24(t, ...x); n.setAttribute("class", "logo l-etape"); n.setAttribute("aria-hidden", "true"); return n; };
  const nomEtape = (e) => e.details.cle === "autre" ? e.details.nom : e.details.cle === "coiffeur" && !R.premierCoiffeur(doc.evenements, e) ? "Coiffeur" : ETAPES[e.details.cle][0];
  function detailsEtape(existant, enfants) {
    const d = existant ? existant.details : {}, enfant = enfants[0];
    let cle = d.cle || "";
    const offertes = R.ETAPES.filter((c) => c === d.cle || R.etapesOffertes(doc.evenements, enfant.id).includes(c));
    const dejaCoiffe = R.etapesDe(doc.evenements, enfant.id).some((e) => e.details.cle === "coiffeur");
    const mot = (c) => existant && c === d.cle && c !== "autre" ? nomEtape(existant) : c === "coiffeur" && dejaCoiffe ? "Coiffeur" : ETAPES[c][0];
    const nom = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: d.nom || "" }), zoneNom = champ("Quel moment ?", nom);
    const puces = offertes.map((c) => el("button", { type: "button", className: "puce-logo", onclick: () => { cle = c; suivre(); if (c === "autre") nom.focus(); } }, dessinEtape(c, 26), mot(c)));
    const suivre = () => { puces.forEach((b, i) => b.setAttribute("aria-pressed", String(offertes[i] === cle))); zoneNom.hidden = cle !== "autre"; };
    suivre();
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "champ" }, el("span", {}, "Quel moment ?"), el("div", { className: "legende large" }, puces)), zoneNom),
      pour() {},
      lire: () => ({ type: "etape", details: { cle, nom: cle === "autre" ? nom.value.trim() : null } })
    };
  }
  /* Dans la fiche : la dernière mesure, le dernier moment, et les deux boutons. */
  function blocGrandir(enfant, evts, maintenant) {
    const derniere = (cle) => R.historiqueMesure(evts, enfant.id, cle)[0], p = derniere("poids"), t = derniere("taille"), etape = R.etapesDe(evts, enfant.id)[0];
    const visites = evts.filter((e) => e.type === "visite"), aujourdhui = R.versIso(maintenant).slice(0, 10);
    const rdv = visites.map((e) => e.details.prochain).filter((j) => j && j >= aujourdhui).sort()[0];
    const memeJour = p && t && jourCourt(p.debut) === jourCourt(t.debut);
    const mesures = memeJour ? [mesureLue("poids", p.details.poids) + ", " + mesureLue("taille", t.details.taille), p] : null;
    const rang = (dessin, fort, doux) => el("p", { className: "fait" }, dessin, el("span", {}, el("strong", {}, fort), " ", el("span", { className: "doux" }, doux)));
    return themeVu("grandir") && el("section", { className: "bloc" }, el("h2", {}, "Grandir"),
      mesures ? rang(logo("visite", 20), mesures[0], "le " + jourCourt(p.debut)) : [["poids", p], ["taille", t]].map(([cle, e]) => e && rang(logo("visite", 20), mesureLue(cle, e.details[cle]), "le " + jourCourt(e.debut))),
      rdv && rang(logo("visite", 20), "Prochain rendez-vous", jourLong(new Date(rdv + "T12:00"))),
      etape && rang(dessinEtape(etape.details.cle, 20), nomEtape(etape), "le " + jourCourt(etape.debut)),
      el("div", { className: "rang-boutons egaux" }, vu("visite") && bouton("Visite médicale", () => ouvrirSaisie("visite", null, false, null, enfant)), vu("etape") && bouton("Moment important", () => ouvrirSaisie("etape", null, false, null, enfant))),
      (visites.length > 0 || etape) && lien("Voir l'évolution et les moments", () => ouvrirEvolution(enfant)));
  }

  function detailsHumeur(existant) {
    let humeur = existant ? existant.details.humeur : "";
    const offertes = R.HUMEURS.filter((h) => vu(h) || h === humeur);
    const puces = offertes.map((h) => el("button", { type: "button", className: "puce-logo", onclick: () => { humeur = h; suivre(); } }, logo(h, 28), LOGOS[h][0]));
    const suivre = () => puces.forEach((b, i) => b.setAttribute("aria-pressed", String(offertes[i] === humeur)));
    suivre();
    return {
      noeud: el("div", { className: "champ" }, el("span", {}, "Humeur"), el("div", { className: "legende" }, puces)),
      pour() {},
      lire: () => ({ type: "humeur", details: { humeur } })
    };
  }
  function detailsLoisir(existant) {
    const d = existant ? existant.details : {};
    let activite = d.activite || "", enfants = [];
    const offertes = R.ACTIVITES.filter((a) => a === d.activite || a !== "bain" && vu(a));
    const puces = offertes.map((a) => el("button", { type: "button", className: "puce-logo", onclick: () => { activite = a; suivre(); if (a === "autre") nom.focus(); } }, logo(a, 24), LOGOS[a][0]));
    const nom = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: d.nom || "" });
    const zoneNom = champ("Quelle activité ?", nom);
    const minutes = jaugeMinutes("Durée en minutes (facultatif)", d.minutes ?? null, { pas: 5, max: 180, reperes: ["0", "1 h", "2 h", "3 h"] });
    const zoneAvis = el("div", { role: "status" });
    const suivre = () => {
      puces.forEach((b, i) => b.setAttribute("aria-pressed", String(offertes[i] === activite)));
      zoneNom.hidden = activite !== "autre";
      zoneAvis.replaceChildren(...(activite === "ecran" && enfants.length ? [avisEcran(enfants)] : []));
    };
    suivre();
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "champ" }, el("span", {}, "Activité"), el("div", { className: "legende" }, puces)), zoneNom, zoneAvis, minutes.noeud),
      pour: (choisis) => { enfants = choisis; suivre(); },
      lire: () => ({ type: "loisir", details: { activite, nom: activite === "autre" ? nom.value.trim() : null, minutes: minutes.lire() } })
    };
  }

  /* Hygiène : autant de gestes qu'on veut en une fois. Un geste noté mais plus suivi est gardé lors d'une correction. */
  function detailsHygiene(existant) {
    const d = existant ? existant.details : { gestes: [] }, gestes = new Set(d.gestes);
    const offerts = R.HYGIENE.filter((g) => vu(g) || gestes.has(g));
    if (!existant && offerts.length === 1) gestes.add(offerts[0]);
    const puces = offerts.map((g) => el("button", { type: "button", className: "puce-logo", onclick: () => { if (!gestes.delete(g)) gestes.add(g); suivre(); } }, logo(g, 26), LOGOS[g][0]));
    const minutes = jaugeMinutes("Durée du bain en minutes (facultatif)", d.minutes ?? null, { pas: 5, max: 60, reperes: ["0", "20", "40", "60 min"] });
    const suivre = () => { puces.forEach((b, i) => b.setAttribute("aria-pressed", String(gestes.has(offerts[i])))); minutes.noeud.hidden = !gestes.has("bain"); };
    suivre();
    return {
      noeud: el("div", { className: "pile" }, el("div", { className: "champ" }, el("span", {}, "Qu'as-tu fait ? Une ou plusieurs choses"), el("div", { className: "legende" }, puces)), minutes.noeud),
      pour() {},
      lire: () => ({ type: "hygiene", details: { gestes: R.HYGIENE.filter((g) => gestes.has(g)), minutes: gestes.has("bain") ? minutes.lire() : null } })
    };
  }

  const SAISIES = {
    repas: { titre: "Repas", details: detailsRepas },
    couche: { titre: "Couche", details: detailsCouchePot },
    sommeil: { titre: "Sommeil", details: detailsSommeil },
    /* « sensible » : personne n'est coché d'office tant que tous les enfants sont choisis, car c'est l'état de départ de l'accueil.
       Dès qu'on en a écarté un, le choix est volontaire et il est repris. */
    temperature: { titre: "Température", details: detailsTemperature, sensible: true },
    hygiene: { titre: "Hygiène", commun: detailsHygiene },
    loisir: { titre: "Loisir", commun: detailsLoisir },
    humeur: { titre: "Humeur", commun: detailsHumeur },
    visite: { titre: "Visite médicale", details: detailsVisite, aide: "L'app garde ce que tu notes. Elle ne compare pas à une courbe et ne donne pas d'avis : pour une question, demande au médecin." },
    etape: { titre: "Moment important", commun: detailsEtape },
    soin: { titre: "Soin ou médicament", details: detailsPageSoin, sensible: true,
      aide: "L'app garde la trace de ce que tu donnes. Elle ne vérifie ni la dose ni le délai entre deux prises : suis la notice ou l'avis médical." }
  };

  /* Une saisie pour un ou plusieurs enfants, ou la correction d'un événement existant. */
  function ouvrirSaisie(genre, existant, deplie, prerempli, pour) {
    if (lectureSeule()) return;
    const s = SAISIES[genre];
    const ouvertA = new Date();
    const enfants = existant ? [enfantDe(existant.enfantId)] : prerempli ? [prerempli.enfant] : pour ? [pour] : actifs();
    const seul = enfants.length === 1;
    const quand = el("input", { type: "datetime-local", value: pourChamp(existant ? existant.debut : ouvertA), max: pourChamp(ouvertA) });
    const fin = el("input", { type: "datetime-local", value: existant && existant.fin ? pourChamp(existant.fin) : "", max: pourChamp(ouvertA) });
    const h = ouvertA.getHours();
    const periode = choix("Période", Object.entries(PERIODES), existant && existant.details.periode ? existant.details.periode : h >= 19 || h < 6 ? "nuit" : "sieste");

    const types = genre === "soin" && !existant && !prerempli ? typesSoin(() => suivreType()) : null;
    /* « commun » : les mêmes détails pour tous les enfants choisis. */
    const commun = s.commun && s.commun(existant, enfants);
    const blocs = enfants.map((enfant) => {
      const dort = genre === "sommeil" && !existant && !!R.resumeEnfant(doc.evenements, enfant.id, ouvertA).sommeilEnCours;
      /* Un enfant propre n'a pas de couche à noter. Propre le jour : on le propose sans le cocher d'office. */
      const propre = genre === "couche" && !existant && enfant.proprete === "propre", jourSec = genre === "couche" && enfant.proprete === "jour" && !R.estLaNuit(enfant, ouvertA);
      const hors = dort || propre;
      const details = commun || s.details(enfant, existant, deplie, prerempli, types);
      const choisi = el("input", { type: "checkbox", checked: !hors && (seul || !jourSec && !ecartes.has(enfant.id) && (!s.sensible || selection().length < actifs().length)), disabled: hors });
      const note = el("input", { type: "text", maxLength: 300, autocomplete: "off", value: existant ? details.note ?? existant.note : "" });
      const bloc = { enfant, details, note, choisi: () => choisi.checked };
      const copier = !existant && !seul && details.copierVers && lien("Copier vers les autres", () => {
        for (const b of blocs) if (b !== bloc && b.choisi()) details.copierVers(b.details);
        annoncer("Copié vers les autres enfants choisis.");
      });
      const corps = el("div", { className: "pile" }, !commun && details.noeud, champ("Note (facultatif)", note), copier);
      bloc.puce = el("label", { className: "puce c-" + enfant.couleur }, choisi, badge(enfant), el("span", {}, enfant.prenom + (dort ? " (dort déjà)" : propre ? " (propre)" : "")));
      bloc.noeud = el("section", { className: "bloc teinte c-" + enfant.couleur },
        el("div", { className: "coche" }, badge(enfant), el("strong", {}, enfant.prenom), seul && dort && el("span", { className: "doux" }, "dort déjà")), corps);
      const voir = () => { bloc.noeud.hidden = !choisi.checked && !seul; corps.hidden = hors; };
      choisi.addEventListener("change", () => { voir(); prevenir(); });
      voir();
      return bloc;
    });
    const prevenir = () => { if (commun) commun.pour(blocs.filter((b) => b.choisi()).map((b) => b.enfant)); };
    prevenir();
    const aide = s.aide && el("p", { className: "doux" }, s.aide), zoneBlocs = el("div", { className: "pile" }, blocs.map((b) => b.noeud), aide);
    const suivreType = () => { zoneBlocs.hidden = !types.lire(); aide.hidden = types.lire() === "temperature"; for (const b of blocs) b.details.suivreType(); };
    if (types) suivreType();

    /* Pour une humeur ou un moment important, on choisit d'abord quoi, puis quand. */
    const enTete = genre === "humeur" || genre === "etape";
    const contenu = el("div", { className: "pile" },
      types && blocPrevusDuJour(enfants),
      !seul && el("div", { className: "pour-qui", role: "group", "aria-label": "Pour qui ?" }, el("span", { className: "doux" }, "Pour qui ?"), el("div", { className: "puces" }, blocs.map((b) => b.puce))),
      genre === "sommeil"
        ? el("div", { className: "pile" }, el("div", { className: "deux" }, champ("Endormi à", quand), champ("Réveillé à (vide = dort encore)", fin)), periode.noeud)
        : genre === "humeur" ? el("div", { className: "pile" }, commun.noeud, el("div", { className: "deux" }, champ("Début", quand), champ("Fin (vide = en cours)", fin)))
        : genre === "etape" ? el("div", { className: "pile" }, commun.noeud, champ("Date et heure", quand))
        : champ(genre === "visite" ? "Date et heure" : "Heure", quand),
      !enTete && commun && commun.noeud, types && types.noeud, zoneBlocs);

    ouvrir(existant ? "Corriger : " + s.titre.toLowerCase() : types ? "Soin" : s.titre, contenu, async () => {
      const maintenant = new Date();
      if (types && !types.lire()) throw new Error("Choisis d'abord ce que tu notes.");
      const retenus = blocs.filter((b) => b.choisi());
      if (!retenus.length) throw new Error("Choisis au moins un enfant, en haut.");
      const debut = lireHeure(quand, existant ? existant.debut : R.versIso(ouvertA));
      let reveil = null;
      if ((genre === "sommeil" || genre === "humeur") && fin.value) reveil = lireHeure(fin, existant && existant.fin);
      const groupe = retenus.length > 1 ? R.nouvelId("grp") : null;
      const aGarder = [], closes = [];
      const retires = [];
      const prets = retenus.flatMap((b) => {
        const nommer = (m) => new Error(seul || existant || commun ? m : b.enfant.prenom + " : " + m);
        let lus;
        try { lus = [].concat(b.details.lire()); } catch (e) { throw nommer(e.message); }
        /* Un repas peut avoir plusieurs parties. Chacune reprend l'ancienne saisie du même type, sinon une autre, sinon elle est nouvelle. */
        const libres = existant ? (b.details.sources || [existant]).map(courant) : [];
        const prendre = (i) => i < 0 ? null : libres.splice(i, 1)[0];
        const sources = lus.map((lu) => prendre(libres.findIndex((x) => x.type === lu.type))).map((x) => x || prendre(libres.length - 1));
        const ancien = sources.map((x) => x && x.repasId).find(Boolean);
        const repasId = ancien || (lus.length > 1 ? R.nouvelId("rep") : null);
        retires.push(...libres);
        return lus.map((lu, i) => {
          if (lu.garder && !aGarder.some((m) => R.memeSoin(m, lu.garder) && (m.enfantId === null || m.enfantId === lu.garder.enfantId))) {
            aGarder.push(Object.assign({ id: R.nouvelId("soi") }, lu.garder, { suivi: R.suiviNeuf(meta, maintenant) }));
          }
          if (genre === "sommeil") lu.details.periode = periode.lire();
          const champs = Object.assign({ type: lu.type, debut, fin: reveil, details: lu.details, note: i === lus.length - 1 ? b.note.value.trim() : "" }, repasId && { repasId, rangRepas: i });
          const e = sources[i] ? reviser(sources[i], champs)
            : Object.assign({ id: R.nouvelId("evt"), enfantId: b.enfant.id, saisieGroupeeId: groupe }, champs, { suivi: R.suiviNeuf(meta, maintenant) });
          const erreur = R.erreurEvenement(e, maintenant);
          if (erreur) throw nommer(erreur);
          if (e.type === "sommeil" && !e.fin) {
            const autre = R.resumeEnfant(doc.evenements.filter((x) => x.id !== e.id), e.enfantId, maintenant).sommeilEnCours;
            if (autre) throw new Error(b.enfant.prenom + " a déjà un sommeil en cours. Note d'abord son réveil.");
          }
          /* Une nouvelle humeur termine celle qui était en cours. */
          if (e.type === "humeur" && !existant) {
            const autre = R.resumeEnfant(doc.evenements, e.enfantId, maintenant).humeurEnCours;
            if (autre && Date.parse(autre.debut) < Date.parse(debut)) closes.push(reviser(courant(autre), { fin: debut }));
          }
          return e;
        });
      }).concat(retires.map((e) => reviser(e, { supprimeLe: R.versIso(maintenant) })));
      prets.push(...closes);
      const avant = new Map(prets.map((e) => [e.id, courant(e)]));
      const nouveaux = prets.filter((e) => !courant(e));
      await appliquer([...prets.map((objet) => ({ collection: "evenements", objet })), ...aGarder.map((objet) => ({ collection: "soins", objet }))]);
      sonner(nouveaux);
      annoncer(existant ? "Correction enregistrée." : (types ? LOGOS[types.lire()][0] : s.titre) + " : " + retenus.map((b) => b.enfant.prenom).join(", "),
        () => essayer(() => changer(prets.map((e) => avant.get(e.id) ? reviser(courant(e), Object.assign(retour(avant.get(e.id)), { supprimeLe: null })) : reviser(courant(e), { supprimeLe: R.versIso(new Date()) })))));
    }, { logos: logosGenre(genre), supprimer: existant && (async () => {
      const parties = blocs[0].details.sources || [existant];
      await changer(parties.map((e) => reviser(courant(e), { supprimeLe: R.versIso(new Date()) })));
      annoncer("Saisie supprimée.", () => essayer(() => changer(parties.map((e) => reviser(courant(e), { supprimeLe: null })))));
    }) });
  }
  const retour = (e) => ({ type: e.type, debut: e.debut, fin: e.fin, details: e.details, note: e.note, repasId: e.repasId, rangRepas: e.rangRepas });

  function reveiller(sommeil) {
    if (lectureSeule()) return;
    return essayer(async () => {
      const e = courant(sommeil);
      const maintenant = new Date();
      if (+maintenant - Date.parse(e.debut) < 1000) return;
      await changer([reviser(e, { fin: R.versIso(maintenant) })]);
      annoncer("Réveil noté : " + enfantDe(e.enfantId).prenom, () => essayer(() => changer([reviser(courant(e), { fin: null })])),
        () => ouvrirSaisie("sommeil", courant(e), true));
    });
  }

  function finirHumeur(humeur) {
    if (lectureSeule()) return;
    return essayer(async () => {
      const e = courant(humeur), maintenant = new Date();
      if (+maintenant - Date.parse(e.debut) < 1000) return;
      await changer([reviser(e, { fin: R.versIso(maintenant) })]);
      annoncer(LOGOS[e.details.humeur][0] + ", fin notée : " + enfantDe(e.enfantId).prenom, () => essayer(() => changer([reviser(courant(e), { fin: null })])),
        () => ouvrirSaisie("humeur", courant(e)));
    });
  }

  /* Le rot vient souvent après l'enregistrement du repas : un seul geste suffit alors. */
  function noterRot(repas) {
    if (lectureSeule()) return;
    return essayer(async () => {
      const e = courant(repas);
      const avant = retour(e);
      await changer([reviser(e, { details: Object.assign({}, e.details, { rot: "oui" }) })]);
      annoncer("Rot noté : " + enfantDe(e.enfantId).prenom, () => essayer(() => changer([reviser(courant(e), avant)])));
    });
  }

  /* ---------- Textes d'un événement ---------- */

  const ROTS = { oui: "rot fait", non: "pas de rot" };
  const LAITS = { maternel: "lait maternel", artificiel: "lait artificiel" };
  const niveau = (n) => NIVEAUX[n - 1].toLowerCase();
  const nomQualite = (q) => R.QUALITES.includes(q) ? q : "";
  function texteRepas(e) {
    const d = e.details;
    if (e.type === "biberon") return d.mlBus + " ml bus";
    const cotes = [["G", d.seinGauche, d.minGauche, d.qualiteGauche], ["D", d.seinDroit, d.minDroite, d.qualiteDroite]].filter(([, choisi, min]) => choisi || min)
      .map(([c, , min, qualite]) => [c, min && min + " min", nomQualite(qualite)].filter(Boolean).join(" "));
    /* Avec un ordre noté, le premier sein est écrit d'abord, avec son numéro. */
    if (d.premierSein && cotes.length === 2) { if (d.premierSein === "droit") cotes.reverse(); cotes.forEach((c, i) => { cotes[i] = (i + 1) + ". " + c; }); }
    const total = R.totalTetee(d);
    return "Tétée" + (total ? " " + R.duree(total * 60000) : "") + (cotes.length ? " (" + cotes.join(", ") + ")" : "");
  }
  /* Le total et l'appréciation d'une tétée doivent se lire en entier, même là où les autres textes sont coupés. */
  const aLireEnEntier = (e) => e.type === "allaitement" && !!(e.details.premierSein || e.details.qualiteGauche || e.details.qualiteDroite || R.totalTetee(e.details));
  /* Toutes les parties d'un repas, sur une ligne. */
  function texteDernier(parties) {
    const rot = parties.map((e) => e.details.rot).find(Boolean);
    return [parties.map((e) => texteRepas(e) + (e.details.quantiteTetee ? ", " + niveau(e.details.quantiteTetee) : "")).join(" + "),
      rot && vu("rot") && ROTS[rot], parties.some((e) => e.details.regurgite) && "a régurgité"].filter(Boolean).join(", ");
  }
  function texte(e) {
    const d = e.details;
    if (R.estRepas(e)) {
      const plus = [];
      if (e.type === "biberon") {
        if (d.mlBus !== d.mlProposes) plus.push("sur " + d.mlProposes + " préparés");
        if (nomDe(LAITS, d.lait)) plus.push(LAITS[d.lait] + (d.marque ? " " + d.marque : ""));
        const c = d.marque && changementDe(e);
        if (c) plus.push(c.avant === null ? "première marque notée" : "changement de marque (avant : " + c.avant + ")");
      } else if (d.quantiteTetee) plus.push(niveau(d.quantiteTetee));
      if (d.rot && vu("rot")) plus.push(ROTS[d.rot]);
      if (d.regurgite) plus.push("a régurgité");
      if (R.repasEntier(doc.evenements, e).length > 1) plus.push("repas mixte");
      return [texteRepas(e), plus.join(", ")];
    }
    const selles = [d.quantiteSelles && niveau(d.quantiteSelles), ["liquide", "molle", "dure"].includes(d.aspect) && d.aspect].filter(Boolean);
    const pipi = vu("pipi"), selle = vu("caca"), peau = vu("peau");
    if (e.type === "couche") return ["Couche : " + [pipi && d.urine && "urine", selle && d.selles && "selles"].filter(Boolean).join(" et "), [pipi && d.urine && d.quantiteUrine && "urine : " + niveau(d.quantiteUrine), selle && selles.length && "selles : " + selles.join(" et "),
      peau && Number.isInteger(d.posterieurRougeur) && "rougeur : " + ROUGEURS[d.posterieurRougeur].toLowerCase(),
      peau && Number.isInteger(d.posterieurBoutons) && "boutons : " + BOUTONS[d.posterieurBoutons].toLowerCase()].filter(Boolean).join(", ")];
    if (e.type === "temperature") return [degres(d.valeur), nomDe(METHODES, d.methode) && "mesure : " + METHODES[d.methode].toLowerCase()];
    if (e.type === "medicament") return [d.nom, texteDose(d)];
    if (e.type === "soin") return [d.nom, "soin"];
    if (e.type === "hygiene") { const l = d.gestes.filter(vu).map((c) => LOGOS[c][0]); return [l.map((n, i) => i ? n.toLowerCase() : n).join(", "), d.minutes ? "bain de " + R.duree(d.minutes * 60000) : "hygiène"]; }
    if (e.type === "loisir") return [nomActivite(d), d.minutes ? R.duree(d.minutes * 60000) : d.activite === "bain" ? "hygiène" : "loisir"];
    if (e.type === "pot") return ["Petit pot : " + ([pipi && d.urine && "urine", selle && d.selles && "selles"].filter(Boolean).join(" et ") || (d.urine || d.selles ? "noté" : "rien cette fois")), ""];
    if (e.type === "etape") return [nomEtape(e), "moment important"];
    if (e.type === "visite") {
      const la = [...Object.keys(MESURES), ...Object.keys(TEXTES_VISITE)].filter((c) => d[c] !== undefined && d[c] !== null);
      return [d.maison ? "Mesures à la maison" : "Visite médicale", la.map((c) => (c === "poids" || c === "taille" ? "" : nomVisite(c).toLowerCase() + " : ") + valeurVisite(c, d)).concat(d.prochain ? "prochain rendez-vous le " + jourCourt(d.prochain + "T12:00") : []).join(", ")];
    }
    if (e.type === "humeur") {
      const nom = LOGOS[d.humeur][0], long = R.finVue(e, new Date()) - Date.parse(e.debut);
      return [nom + (e.fin ? " : " + R.duree(long) : ""), e.fin ? "jusqu'à " + heure(e.fin) : long ? "en cours" : "fin non notée"];
    }
    const nom = nomDe(PERIODES, d.periode) || "Sieste";
    const plus = [e.fin ? "jusqu'à " + heure(e.fin) : "en cours", nomDe(LIEUX, d.lieu).toLowerCase(),
      nomDe(HUMEURS, d.endormissement) && "endormissement : " + HUMEURS[d.endormissement].toLowerCase(),
      nomDe(REVEILS, d.reveil) && "réveil : " + REVEILS[d.reveil].toLowerCase()].filter(Boolean).join(", ");
    return [e.fin ? nom + " : " + R.duree(Date.parse(e.fin) - Date.parse(e.debut)) : nom, plus];
  }
  const changementDe = (e) => R.changementsLait(siens({ id: e.enfantId })).find((c) => c.id === e.id);
  function texteTotal(t) {
    const p = [];
    if (t.biberons || !t.tetees && vu("biberon")) p.push(t.ml + " ml");
    if (t.tetees || !p.length) p.push(t.tetees + (t.tetees > 1 ? " tétées" : " tétée"));
    return p.join(" + ");
  }

  /* ---------- Écrans ---------- */

  function entete(titre, ...boutons) {
    return el("header", { className: "entete" }, el("h1", {}, titre), el("div", {}, boutons));
  }
  const aller = (v) => () => { vue = v; ouvert = ficheEntiere = false; joursVisibles = 7; jourVu = R.decalerJour(new Date(), 0);
    /* L'historique part de la sélection de l'accueil, puis garde la sienne : regarder un seul enfant ne change pas pour qui on note. */
    /* Il montre tout au départ : un ancien filtre oublié ferait croire que rien n'a été noté. */
    if (v === "historique") {
      logosVus.clear(); logoMois = null; toutVoir = false;
      horsVue = new Set(doc.enfants.filter((e) => e.statut !== "actif" || ecartes.has(e.id)).map((e) => e.id));
    }
    afficher(); scrollTo(0, 0); };

  function mesure(libelle, valeur, detail) {
    return el("div", { className: "mesure" }, el("span", { className: "doux" }, libelle), el("span", { className: "grand" }, valeur), detail && el("span", { className: "doux" }, detail));
  }

  const ageLu = (enfant, maintenant) => !enfant.dateNaissance ? "" : R.age(enfant.dateNaissance, maintenant) +
    (enfant.datePrevue && enfant.datePrevue > enfant.dateNaissance ? " (corrigé : " + R.age(enfant.datePrevue, maintenant) + ")" : "");

  /* Les dernières heures d'un enfant : une barre règle la durée, le résumé et la liste suivent sous le doigt. */
  let heuresFiche = 6, derniereGlisse = 0;
  function blocHeures(enfant, evts) {
    const titre = el("h2", {}), corps = el("div", {});
    const curseur = el("input", { type: "range", className: "curseur", min: "1", max: "24", step: "1", "aria-label": "Heures à montrer", value: String(heuresFiche),
      oninput: () => { heuresFiche = Number(curseur.value); derniereGlisse = Date.now(); montrer(); } });
    const jourDe = (e) => pourChamp(e.debut).slice(0, 10);
    /* Un titre sépare les saisies d'un autre jour, car une ligne ne montre que l'heure. */
    const lignes = (liste, maintenant) => {
      const hier = R.versIso(R.decalerJour(maintenant, -1)).slice(0, 10);
      let j = R.versIso(maintenant).slice(0, 10);
      return liste.flatMap((e) => { const d = jourDe(e), autre = d !== j; j = d; return [autre && el("p", { className: "autre-jour" }, d === hier ? "Hier" : jourLong(new Date(d + "T12:00"))), ligneCourte(e)]; });
    };
    const historique = el("button", { type: "button", className: "bouton", "aria-label": "Historique de " + enfant.prenom, onclick: () => { mode = "liste"; aller("historique")(); horsVue = new Set(doc.enfants.filter((e) => e.id !== enfant.id).map((e) => e.id)); afficher(); } }, "Historique");
    const montrer = () => {
      const maintenant = new Date(), de = +maintenant - heuresFiche * 3600000;
      const passes = evts.filter((e) => Date.parse(e.debut) <= +maintenant).sort(plusRecent);
      const liste = passes.filter((e) => R.finVue(e, maintenant) >= de);
      const b = R.bilanEntre(evts, de, +maintenant + 1, maintenant);
      const nom = heuresFiche === 1 ? "Dernière heure" : heuresFiche + " dernières heures";
      titre.textContent = nom;
      curseur.setAttribute("aria-valuetext", nom);
      corps.replaceChildren(...(liste.length ? [remplir(ORDRE_DEPART, b, 9999, 1, 20), ...lignes(ficheEntiere ? liste : liste.slice(0, 6), maintenant),
        !ficheEntiere && liste.length > 6 && lien("Voir les " + liste.length + " saisies", () => { ficheEntiere = true; montrer(); })]
        : [el("p", { className: "doux" }, passes.length ? "Rien de noté pendant ce temps. La dernière saisie :" : "Rien de noté pour l'instant."), ...lignes(passes.slice(0, 1), maintenant)]).filter(Boolean));
    };
    montrer();
    return el("section", { className: "bloc ramasse heures" }, titre, curseur, el("div", { className: "reperes", "aria-hidden": "true" }, ["1 h", "6", "12", "18", "24 h"].map((t) => el("span", {}, t))), corps, historique);
  }

  /* Un soin prévu et ce qui en est noté aujourd'hui. */
  function etatPrevu({ soin, prevu, notes }) {
    const complet = notes.length >= (prevu.fois || 1);
    return { complet, detail: [soin.genre === "medicament" && prevu.dose !== null && texteDose(prevu), prevu.fois && prevu.fois + " fois par jour"].filter(Boolean).join(", "),
      etat: !notes.length ? "Non noté aujourd'hui" : (prevu.fois > 1 ? (complet ? "✓ " : "") + "Noté " + notes.length + " fois sur " + prevu.fois + " : " : "✓ Noté à ") + notes.map((e) => heure(e.debut)).join(", ") };
  }
  /* En haut de la page Soin, pour tous les responsables : ce qui est prévu aujourd'hui, à noter d'un geste. */
  function blocPrevusDuJour(enfants) {
    const lignes = enfants.flatMap((enfant) => prevusDe(enfant, new Date()).map((x) => {
      const { complet, detail, etat } = etatPrevu(x), { soin, prevu } = x;
      return el("div", { className: "prevu c-" + enfant.couleur }, enfants.length > 1 ? badge(enfant) : logo(soin.genre, 24),
        el("div", { className: "prevu-nom" }, el("strong", {}, soin.nom + (enfants.length > 1 ? ", " + enfant.prenom : "")), detail && el("span", { className: "doux" }, detail), el("span", { className: complet ? "etat-choix" : "doux" }, etat)),
        el("button", { type: "button", className: "bouton" + (complet ? "" : " principal"), "aria-label": "Noter : " + soin.nom + ", " + enfant.prenom, onclick: async () => { if (soin.genre !== "medicament") feuille.close(); await noterPrevu(enfant, soin, prevu); } }, "Noter"));
    }));
    return lignes.length > 0 && el("section", { className: "pile" }, el("h2", {}, "Prévus aujourd'hui"), lignes,
      el("p", { className: "doux" }, "« Non noté » ne veut pas dire « non fait »."), el("h2", {}, "Autre chose"));
  }
  /* Dans les réglages de l'enfant : ce qui revient chaque jour. */
  function reglagePrevus(enfant) {
    const zone = el("section", { className: "pile" });
    const montrer = () => zone.replaceChildren(el("h2", {}, "Soins prévus chaque jour"),
      ...prevusDe(enfant, new Date()).map((x) => el("div", { className: "prevu" }, logo(x.soin.genre, 24),
        el("button", { type: "button", className: "prevu-nom", "aria-label": "Modifier ce qui est prévu : " + x.soin.nom, onclick: () => parDessus(() => ouvrirPrevu(enfant, x.soin, x.prevu), montrer) },
          el("strong", {}, x.soin.nom), el("span", { className: "doux" }, etatPrevu(x).detail || "Chaque jour")))),
      el("p", { className: "doux" }, "Ce qui revient chaque jour, par exemple un bandage ou un médicament. Pour le noter, touche « Soin »."),
      bouton("Ajouter un soin prévu", () => parDessus(() => ouvrirPrevu(enfant), montrer)));
    montrer();
    surDonnees = () => { if (zone.isConnected) montrer(); };
    return zone;
  }
  /* Ouvre une feuille par-dessus une autre, puis remet la première avec ce qui y était déjà tapé. */
  function parDessus(ouvrirAutre, ensuite) {
    const avant = feuille.firstElementChild, haut = feuille.scrollTop;
    ouvrirAutre();
    feuille.addEventListener("close", () => { feuille.replaceChildren(avant); feuille.showModal(); ensuite(); feuille.scrollTop = haut;
      /* « Annuler » doit rester à portée : la feuille cache et bloque tout ce qui est derrière elle. */
      feuille.append(annonce);
      feuille.addEventListener("close", () => document.body.append(annonce), { once: true });
    }, { once: true });
  }

  /* La journée organisée : un moment par ligne, et un bouton par chose prévue, qui ouvre la saisie ou la correction. */
  function blocJournee(enfant, evts, maintenant) {
    const moments = R.journee(evts, enfantVu(enfant), maintenant), plages = R.plagesDe(enfant);
    return moments.length > 0 && el("section", { className: "bloc teinte c-" + enfant.couleur }, el("h2", {}, "Sa journée"),
      moments.map((m) => el("div", { className: "moment" + (m.enCours ? " en-cours" : "") },
        el("p", {}, el("strong", {}, MOMENTS[m.moment][0]), " ", el("span", { className: "doux" }, plageLue(plages[m.moment]) + (m.enCours ? ", maintenant" : ""))),
        el("div", { className: "puces" }, m.prevus.map(({ habitude: h, note }) => {
          const etat = note ? "✓ " + heure(note.debut) : m.passe ? "non noté" : m.enCours ? "à noter" : "prévu";
          return el("button", { type: "button", className: "chose" + (note ? " notee" : ""), "aria-label": nomHabitude(h) + " : " + etat, onclick: () => note ? corriger(note) : ouvrirSaisie(h.prevoir, null, false, null, enfant) },
            logo(logosGenre(h.prevoir)[0], 20), el("strong", {}, PREVOIR[h.prevoir]), el("span", { className: note ? "etat-choix" : "doux" }, etat));
        })))),
      el("p", { className: "doux" }, "C'est votre organisation, pas un conseil de l'app. « Non noté » ne veut pas dire « non fait »."));
  }

  function ecranFiche() {
    const enfant = enfantDe(fiche), maintenant = new Date();
    const evts = siens(enfant);
    return [entete("Fiche", peutRegler() && el("button", { type: "button", className: "lien", "aria-label": "Réglages de " + enfant.prenom, onclick: () => enAdmin(() => ouvrirEnfant(enfantDe(enfant.id))) }, "Réglages"), lien("Retour", aller("accueil"))),
      el("div", { className: "pile" },
        el("div", { className: "qui c-" + enfant.couleur }, badge(enfant, true), el("span", { className: "nom" }, el("strong", {}, enfant.prenom), el("span", { className: "doux" }, [ageLu(enfant, maintenant), jourLong(maintenant)].filter(Boolean).join(" · ")))),
        blocJournee(enfant, evts, maintenant),
        blocLait(enfant, evts),
        blocHeures(enfant, evts),
        blocGrandir(enfant, evts, maintenant))];
  }

  /* Marques de lait en poudre : les dates et les faits, sans rien en conclure. */
  function blocLait(enfant, evts) {
    const c = R.changementsLait(evts).slice().reverse();
    return c.length > 0 && vu("marque") && el("section", { className: "bloc ramasse" }, el("h2", {}, "Lait en poudre"),
      c.slice(0, 3).map((x, i) => el("p", { className: i ? "doux" : "" }, el("strong", {}, x.marque), " depuis le " + jourCourt(x.depuis))),
      lien(vu("caca") ? "Voir le lait et les selles" : "Voir les dates", () => ouvrirLaitSelles(enfant, evts)));
  }
  const jourCourt = (d) => new Date(d).toLocaleDateString("fr-BE", { day: "numeric", month: "short", year: "numeric" });
  function ouvrirLaitSelles(enfant, evts) {
    const ids = new Set(R.changementsLait(evts).map((c) => c.id));
    const depuis = +R.decalerJour(new Date(), -30);
    const liste = evts.filter((e) => ids.has(e.id) || (e.type === "couche" || e.type === "pot") && vu("caca") && e.details.selles && Date.parse(e.debut) >= depuis);
    ouvrirDetail("Lait et selles : " + enfant.prenom, el("div", { className: "pile" },
      el("p", { className: "doux" }, "Changements de marque, datés du premier biberon noté, et selles des 30 derniers jours. Ces dates ne prouvent pas un lien entre les deux. En cas de diarrhée ou de doute, demande un avis médical."),
      parJours(liste).map(([j, l]) => el("section", { className: "jour" }, el("h2", {}, jourLong(new Date(j + "T12:00"))), l.map(ligne)))));
  }

  /* Un soin se note en un geste. Un médicament passe par la feuille de saisie, qui montre l'enfant, le nom, la dose et la dernière prise. */
  function noterPrevu(enfant, soin, prevu) {
    if (lectureSeule()) return;
    if (soin.genre === "medicament") return ouvrirSaisie("soin", null, false, { enfant, genre: soin.genre, nom: soin.nom, dose: prevu.dose, unite: prevu.unite });
    return essayer(async () => {
      const maintenant = new Date();
      const e = { id: R.nouvelId("evt"), enfantId: enfant.id, saisieGroupeeId: null, type: "soin", debut: R.versIso(maintenant), fin: null, details: { nom: soin.nom }, note: "", suivi: R.suiviNeuf(meta, maintenant) };
      await changer([e]);
      sonner([e]);
      annoncer(soin.nom + " noté : " + enfant.prenom, () => essayer(() => changer([reviser(courant(e), { supprimeLe: R.versIso(new Date()) })])));
    });
  }

  /* Prévoir un soin pour un enfant. Il vient de la même liste que les réglages, et s'y ajoute s'il est nouveau. */
  function ouvrirPrevu(enfant, soin, prevu) {
    const liste = R.soinsPour(doc.soins, enfant.id);
    const genre = choix("Type", Object.entries(GENRES), soin ? soin.genre : "soin", () => suivre());
    const nom = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: soin ? soin.nom : "", oninput: () => suivre() });
    const puces = soin ? [] : liste.map((m) => el("button", { type: "button", className: "bouton", onclick: () => { genre.ecrire(m.genre); nom.value = m.nom; suivre(); } }, logo(m.genre, 18), " " + m.nom));
    const fois = nombre("Fois par jour (facultatif)", prevu ? prevu.fois : null, 1);
    const dose = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", value: prevu && prevu.dose ? virgule(prevu.dose) : "" });
    const unites = prevu && prevu.unite && !UNITES.includes(prevu.unite) ? [...UNITES, prevu.unite] : UNITES;
    const unite = el("select", {}, el("option", { value: "" }, "Unité"), unites.map((u) => el("option", { value: u, selected: !!prevu && u === prevu.unite }, u)));
    const zoneDose = el("div", { className: "pile" }, el("div", { className: "deux-serre" }, champ("Dose prescrite (facultatif)", dose), champ("Unité", unite)),
      el("p", { className: "doux" }, "Recopie la dose de l'ordonnance ou de la notice. L'app ne la vérifie pas."));
    const suivre = () => {
      zoneDose.hidden = genre.lire() !== "medicament";
      puces.forEach((b, i) => b.setAttribute("aria-pressed", String(R.memeSoin(liste[i], { genre: genre.lire(), nom: nom.value }))));
    };
    suivre();
    const identite = soin ? el("p", {}, logo(soin.genre, 20), " ", el("strong", {}, soin.nom)) : el("div", { className: "pile" },
      puces.length > 0 && el("div", { className: "champ" }, el("span", {}, "Ta liste"), el("div", { className: "puces" }, puces)), genre.noeud, champ(puces.length ? "Nom (choisi dans ta liste ou tapé à la main)" : "Nom", nom));
    const ranger = (objet) => appliquer([{ collection: "soins", objet }]);
    const actuel = (id) => doc.soins.find((x) => x.id === id);
    const sans = (s) => (s.prevus || []).filter((p) => p.enfantId !== enfant.id);
    ouvrir((soin ? "Soin prévu pour " : "Prévoir un soin pour ") + enfant.prenom, el("div", { className: "pile" }, identite, fois.noeud, zoneDose), async () => {
      const medicament = genre.lire() === "medicament";
      const v = medicament ? lireDecimal(dose.value) : null;
      const p = { enfantId: enfant.id, fois: fois.lire(), dose: v, unite: v === null ? null : unite.value || null };
      const n = nom.value.trim();
      if (!n) throw new Error("Indique un nom.");
      const erreur = R.erreurPrevu(p);
      if (erreur) throw new Error(erreur);
      const cible = soin ? actuel(soin.id) : liste.find((m) => R.memeSoin(m, { genre: genre.lire(), nom: n }));
      if (!soin && cible && sans(cible).length < (cible.prevus || []).length) throw new Error("Ce soin est déjà prévu pour " + enfant.prenom + ".");
      await ranger(cible ? reviser(cible, { prevus: [...sans(cible), p] })
        : { id: R.nouvelId("soi"), genre: genre.lire(), nom: n, enfantId: enfant.id, prevus: [p], suivi: R.suiviNeuf(meta, new Date()) });
    }, { texteSupprimer: "Ne plus prévoir", supprimer: soin && (async () => {
      const avant = actuel(soin.id).prevus;
      await ranger(reviser(actuel(soin.id), { prevus: sans(actuel(soin.id)) }));
      annoncer(soin.nom + " n'est plus prévu. Il reste dans ta liste.", () => essayer(() => ranger(reviser(actuel(soin.id), { prevus: avant }))));
    }) });
  }

  /* « Repas après le dodo » : les mots des habitudes, choisies par les parents. */
  const PREVOIR = { repas: "Repas", sommeil: "Dodo", couche: "Couche", hygiene: "Toilette", loisir: "Jeu" };
  const LOGOS_GENRE = { repas: ["biberon", "tetee"], couche: ["lange"], sommeil: ["sommeil"], temperature: ["temperature"], soin: ["temperature", "medicament", "soin"], hygiene: ["bain"], loisir: ["jeu"], humeur: ["joyeux"], visite: ["visite"], etape: ["etape"] };
  const MOMENTS = { matin: ["Matin", "le matin"], midi: ["Midi", "à midi"], apresmidi: ["Après-midi", "l'après-midi"], soiree: ["Soirée", "en soirée"], nuit: ["Nuit", "la nuit"] };
  const nomHabitude = (h) => PREVOIR[h.prevoir] + (h.apres ? " après " + PREVOIR[h.apres].toLowerCase() : "") + (h.moment ? " " + MOMENTS[h.moment][1] : "");
  const heureLue = (h) => Number(h.slice(0, 2)) + " h" + (h.slice(3) === "00" ? "" : " " + h.slice(3));
  const plageLue = (p) => heureLue(p[0]) + " à " + heureLue(p[1]);

  const HEURES_FRISE = 6;
  const colonnesAccueil = () => { const n = actifs().length; return n <= 3 ? Math.max(1, n) : 2; };

  /* Les humeurs se rangent en barres, à droite de la colonne. Une barre courte garde la place de son visage et pousse la suivante. */
  function poserHumeurs(barres, hauteur, poser) {
    let bas = 0;
    for (const [e, de, a] of barres) {
      const haut = Math.min(Math.max(de, bas), hauteur - 16), long = Math.max(16, Math.min(a, hauteur) - haut);
      poser(e, haut, long, logo(e.details.humeur, 14));
      bas = haut + long + 1;
    }
  }

  /* Frise des dernières heures : le temps descend, « maintenant » est en bas. Ce n'est qu'un aperçu : les saisies se corrigent depuis la fiche. */
  function frise(enfant, evts, maintenant) {
    const de = +maintenant - HEURES_FRISE * 3600000;
    const hauteur = Math.round(Math.min(240, Math.max(110, innerHeight * (innerHeight < 700 ? 0.2 : 0.25)))), taille = 17, pas = taille + 2;
    const n = colonnesAccueil();
    const largeur = (Math.min(760, document.documentElement.clientWidth) - 32 - 8 * (n - 1)) / n - 18;
    const y = (t) => (Math.max(t, de) - de) / (+maintenant - de) * hauteur;
    const placer = (noeud, haut, h) => { noeud.style.top = haut + "px"; if (h) noeud.style.height = h + "px"; return noeud; };
    const vus = evts.filter((e) => Date.parse(e.debut) <= +maintenant && R.finVue(e, maintenant) >= de);
    const piste = placer(el("span", { className: "piste", "aria-hidden": "true" }), 0, hauteur);
    const h = new Date(de);
    h.setMinutes(0, 0, 0);
    for (let t = +h + 3600000; t < +maintenant; t += 3600000) {
      const heureT = new Date(t).getHours();
      piste.append(placer(el("span", { className: "heure" }, heureT % 2 === 0 && y(t) > 6 && y(t) < hauteur - 8 && el("span", {}, heureT + "h")), y(t)));
    }
    const groupes = [], barresHumeur = [];
    for (const e of vus.slice().sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut))) {
      const t = Date.parse(e.debut);
      if (e.type === "sommeil") {
        const haut = Math.min(y(t), hauteur - 8), long = Math.max(8, y(e.fin ? Date.parse(e.fin) : +maintenant) - haut);
        piste.append(placer(el("span", { className: "dodo" }, long >= 15 && logo("sommeil", 11)), haut, long));
        continue;
      }
      if (e.type === "humeur") { barresHumeur.push([e, y(t), y(R.finVue(e, maintenant))]); continue; }
      const cles = R.logosDe(e).filter((c) => ORDRE_DEPART.includes(c)), haut = Math.min(y(t), hauteur - pas), g = groupes[groupes.length - 1];
      if (!cles.length) cles.push("lange");
      if (g && haut < g.haut + pas) g.cles.push(...cles); else groupes.push({ haut, cles: [...cles] });
    }
    poserHumeurs(barresHumeur, hauteur, (e, haut, long, dessin) => piste.append(placer(el("span", { className: "humeur h-" + e.details.humeur }, dessin), haut, long)));
    const places = Math.max(1, Math.floor((largeur - 34 - (barresHumeur.length ? 17 : 0)) / pas));
    for (const g of groupes) {
      const tri = ORDRE.filter((c) => g.cles.includes(c)), montres = tri.length > places ? tri.slice(0, Math.max(1, places - 1)) : tri;
      piste.append(placer(el("span", { className: "evt" }, montres.map((c) => {
        const combien = g.cles.filter((x) => x === c).length;
        return el("span", { className: "marque" }, logo(c, taille), combien > 1 && el("sup", {}, String(combien)));
      }), montres.length < tri.length && el("strong", { className: "plus" }, "+" + (tri.length - montres.length))), g.haut, pas));
    }
    const liste = vus.slice().sort(plusRecent);
    const passe = evts.filter((e) => Date.parse(e.debut) <= +maintenant).sort(plusRecent)[0];
    if (!vus.length) piste.append(el("span", { className: "vide" }, passe ? ["Rien depuis " + HEURES_FRISE + " h. Dernier : ", logo(R.logosDe(passe).find(vu) || "lange", 16), " il y a " + R.duree(+maintenant - Date.parse(passe.fin || passe.debut))] : "Rien de noté"));
    const titre = HEURES_FRISE + " dernières heures : " + enfant.prenom;
    return el("div", { className: "frise", role: "img", "aria-label": titre + ". " + (liste.map((e) => heure(e.debut) + ", " + texte(e)[0]).join(" ; ") || "Rien de noté") }, piste);
  }

  /* Texte réservé aux lecteurs d'écran, là où l'écran montre un logo. */
  const lu = (t) => el("span", { className: "cache" }, t);
  /* Appui long : on attend une demi-seconde, sans bouger. Un défilement ou un relâchement l'annule.
     Quand il a réussi, le clic qui suit le relâchement est ignoré : la carte reste choisie. */
  const APPUI_LONG = 500;
  let appuiEnCours = false;
  function attendreAppui(ev, action) {
    if (!ev.isPrimary || ev.button) return;
    const { clientX, clientY } = ev, carte = ev.currentTarget;
    let reussi = false;
    appuiEnCours = true;
    carte.classList.add("appui");
    const minuteur = setTimeout(() => {
      reussi = true;
      carte.classList.remove("appui");
      if (navigator.vibrate) navigator.vibrate(15);
      action();
    }, APPUI_LONG);
    const bouge = (e) => { if (!reussi && Math.hypot(e.clientX - clientX, e.clientY - clientY) > 10) finir(); };
    const avaler = (e) => { e.preventDefault(); e.stopPropagation(); };
    function finir(e) {
      /* La fiche vient de s'ouvrir et de remonter en haut : le doigt, lui, est encore posé. */
      if (reussi && e && e.type === "scroll") return;
      clearTimeout(minuteur);
      appuiEnCours = false;
      carte.classList.remove("appui");
      for (const n of ["pointerup", "pointercancel", "scroll"]) removeEventListener(n, finir, true);
      removeEventListener("pointermove", bouge, true);
      if (!reussi) return;
      addEventListener("click", avaler, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", avaler, true), 80);
    }
    for (const n of ["pointerup", "pointercancel", "scroll"]) addEventListener(n, finir, true);
    addEventListener("pointermove", bouge, true);
  }
  /* Le menu du téléphone (copier, partager) ne doit pas s'ouvrir pendant l'appui. */
  addEventListener("contextmenu", (e) => { if (appuiEnCours) e.preventDefault(); });

  function carteEnfant(enfant, maintenant) {
    const evts = siens(enfant), r = R.resumeEnfant(evts, enfant.id, maintenant);
    const ilYA = (iso) => R.duree(+maintenant - Date.parse(iso));
    const plusieurs = actifs().length > 1;
    const choisi = !ecartes.has(enfant.id);
    const basculer = () => {
      if (choisi) ecartes.add(enfant.id); else ecartes.delete(enfant.id);
      afficher();
      const b = document.getElementById("choix-" + enfant.id);
      if (b) b.focus({ preventScroll: true });
    };
    const voirFiche = () => { fiche = enfant.id; aller("fiche")(); scrollTo(0, 0); };
    const identite = [badge(enfant), el("span", { className: "nom" }, el("strong", {}, enfant.prenom)),
      plusieurs && el("span", { className: "etat-choix" }, el("span", { className: "rond", "aria-hidden": "true" }, choisi ? "✓" : ""), el("span", { className: "cache" }, choisi ? "Sélectionné" : "Non sélectionné"))];
    const parties = r.repas ? R.repasEntier(evts, r.repas) : [];
    const prevus = prevusDe(enfant, maintenant), faits = prevus.filter((x) => x.notes.length >= (x.prevu.fois || 1)).length;
    const recent = (e) => e && +maintenant - Date.parse(e.debut) < R.JOUR;
    /* Chaque rang existe toujours, même vide, pour que les cartes restent alignées entre elles.
       Toute la carte réagit au doigt ; le bouton du haut sert aussi au clavier et aux lecteurs d'écran. */
    return el("article", { className: "enfant c-" + enfant.couleur + (plusieurs ? choisi ? " choisi" : " ecarte" : ""),
      onclick: (ev) => { if (plusieurs && !ev.target.closest(".gestes, .remarques button")) basculer(); },
      onpointerdown: (ev) => { if (choisi && !ev.target.closest(".gestes, .remarques button")) attendreAppui(ev, voirFiche); } },
      plusieurs ? el("button", { type: "button", className: "qui", id: "choix-" + enfant.id, "aria-pressed": String(choisi) }, identite) : el("div", { className: "qui" }, identite),
      !themeVu("repas") ? el("div", {}) : el("div", { className: "repas" }, el("p", {}, logo(r.repas && r.repas.type === "allaitement" || !vu("biberon") ? "tetee" : "biberon", 20), lu(r.repas ? "Dernier repas il y a" : "Dernier repas"), el("strong", { className: "grand" }, r.repas ? ilYA(r.repas.debut) : "–")),
        r.repas && el("p", { className: "doux" + (parties.some(aLireEnEntier) ? " entier" : "") }, texteDernier(parties))),
      el("div", { className: "resume" }, themeVu("repas") && el("p", {}, el("span", { className: "doux" }, "24 h"), lu(" : bu"), " ", el("strong", {}, texteTotal(r.total24h))),
        (r.sommeilEnCours || r.sommeil) && el("p", {}, logo("sommeil", 14), " ", el("span", { className: "doux" }, r.sommeilEnCours ? "dort" : "éveil"), lu(" depuis"), " ", el("strong", {}, ilYA(r.sommeilEnCours ? r.sommeilEnCours.debut : r.sommeil.fin)))),
      el("div", { className: "resume" },
        r.humeurEnCours && el("p", {}, logo(r.humeurEnCours.details.humeur, 14), " ", el("span", { className: "doux" }, LOGOS[r.humeurEnCours.details.humeur][0].toLowerCase()), lu(" depuis"), " ", el("strong", {}, ilYA(r.humeurEnCours.debut))),
        recent(r.temperature) && el("p", {}, logo("temperature", 14), " ", el("strong", {}, degres(r.temperature.details.valeur)), " ", lu("il y a "), el("span", { className: "doux" }, ilYA(r.temperature.debut))),
        recent(r.medicament) && el("p", {}, logo("medicament", 14), " ", el("strong", {}, r.medicament.details.nom + ", " + texteDose(r.medicament.details)), " ", el("span", { className: "doux" }, "il y a " + ilYA(r.medicament.debut)))),
      frise(enfant, evts, maintenant),
      /* Sous la frise, ce qui vient ensuite : les habitudes en attente. */
      el("div", { className: "remarques" }, droitsDe(responsable()).noter && R.attentes(evts, enfantVu(enfant), maintenant).map((h) => el("button", { type: "button", className: "bouton", "aria-label": "Noter : " + nomHabitude(h) + ", " + enfant.prenom, onclick: () => ouvrirSaisie(h.prevoir, null, false, null, enfant) }, logo(logosGenre(h.prevoir)[0], 16), el("span", {}, nomHabitude(h))))),
      el("div", { className: "gestes" },
        el("button", { type: "button", className: "bouton", "aria-label": "Voir la fiche : " + enfant.prenom, onclick: voirFiche }, "Voir la fiche"),
        droitsDe(responsable()).noter && [prevus.length > 0 && el("button", { type: "button", className: "bouton", "aria-label": "Soins prévus : " + enfant.prenom + ", " + faits + " sur " + prevus.length, onclick: () => ouvrirSaisie("soin", null, false, null, enfant) }, "Soins ", el("span", { className: "compte" }, logo("soin", 15), faits + "/" + prevus.length)),
        r.repas && vu("rot") && R.rotProposable(parties, maintenant) && bouton("Noter le rot", () => noterRot(parties.find((e) => e.details.rot) || r.repas)),
        r.sommeilEnCours && bouton("Noter le réveil", () => reveiller(r.sommeilEnCours)),
        r.humeurEnCours && bouton("Fin : " + LOGOS[r.humeurEnCours.details.humeur][0].toLowerCase(), () => finirHumeur(r.humeurEnCours))]));
  }

  function rappelSauvegarde(maintenant) {
    if (!doc.evenements.length || !peutRegler()) return null;
    const depuis = Date.parse(meta.derniereSauvegarde || doc.espace.creeLe);
    if (+maintenant - depuis < 7 * R.JOUR) return null;
    return el("section", { className: "bloc" }, el("p", {}, "Les données n'existent que sur cet appareil. Pense à en garder une copie."),
      codeAdmin() ? bouton("Ouvrir les réglages", aller("reglages")) : bouton("Faire une sauvegarde", exporter));
  }

  /* Une demande de retrait du code se voit par tous, pour qu'elle ne passe pas inaperçue. */
  function rappelRetrait() {
    const le = V.retraitLe(codeAdmin());
    return le && el("section", { className: "bloc" }, el("p", {}, "Retrait du code admin demandé. Le code disparaîtra le " + new Date(le).toLocaleString("fr-BE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + ". Pour l'éviter, entre le code dans les réglages."),
      bouton("Ouvrir les réglages", aller("reglages")));
  }

  function ecranAccueil() {
    const maintenant = new Date();
    return [entete("Aujourd'hui", lien("Historique", aller("historique")), lien("Réglages", aller("reglages")), el("button", { type: "button", className: "lien aide", "aria-label": "Aide : que veut dire chaque logo ?", onclick: ouvrirAide }, el("span", { "aria-hidden": "true" }, "?"))),
      el("div", { className: "pile" }, choixFamille(), rappelRetrait(), rappelMaj(), blocInstaller(true), rappelSauvegarde(maintenant),
        el("div", { className: "enfants n" + colonnesAccueil() }, actifs().map((e) => carteEnfant(e, maintenant))))];
  }

  const corriger = (e) => ouvrirSaisie(R.estRepas(e) ? "repas" : e.type === "medicament" ? "soin" : e.type === "pot" ? "couche" : e.type, e);

  /* Les logos remplacent le texte ; leur nom reste écrit dans la légende et lu par les lecteurs d'écran. */
  const dessin24 = (t, ...formes) => svg("svg", { viewBox: "0 0 24 24", width: t, height: t }, ...formes.map(([nom, a]) => svg(nom, a)));
  const visage = (t, ...traits) => dessin24(t, ["circle", { cx: 12, cy: 12, r: 10, class: "trace" }], ...traits);
  const LOGOS = {
    biberon: ["Biberon", (t) => svg("svg", { viewBox: "0 0 24 30", width: t * 0.8, height: t }, svg("path", { d: "M9 7q0-5 3-6 3 1 3 6Z", class: "clair" }),
      svg("rect", { x: 6, y: 7, width: 12, height: 4, rx: 1 }), svg("path", { d: "M5 12h14v13q0 4-4 4H9q-4 0-4-4Z", class: "trace" }), svg("path", { d: "M7 18h10v7q0 2-2 2H9q-2 0-2-2Z" }))],
    marque: ["Marque de lait", (t) => dessin24(t, ["path", { d: "M5 7h14v13.5H5Z", class: "trace" }], ["path", { d: "M4 3h16v4H4Z" }], ["path", { d: "M12 9.5c2 2.6 3 4 3 5.300a3 3 0 0 1-6 0c0-1.300 1-2.700 3-5.300Z" }])],
    tetee: ["Tétée", (t) => svg("svg", { viewBox: "12 2 86 118", width: t * 0.8, height: t * 1.1 }, ...scenesTetee("droit"))],
    lange: ["Lange", (t) => svg("svg", { viewBox: "0 0 32 26", width: t * 1.15, height: t * 0.95 }, svg("path", { d: "M2 3h28v8q-8 1-9 12h-10Q10 12 2 11Z", class: "trace" }),
      svg("path", { d: "M2 7h6M24 7h6" , class: "trace" }))],
    pipi: ["Pipi", (t) => goutte(t)],
    caca: ["Caca", (t) => caca(t * 0.95)],
    peau: ["Rougeur, boutons", (t) => { const n = vignette(4, 1); n.setAttribute("width", t * 1.2); n.setAttribute("height", t * 0.86); return n; }],
    sommeil: ["Sommeil", (t) => svg("svg", { viewBox: "0 0 24 24", width: t, height: t }, svg("path", { d: "M20 15A9 9 0 1 1 10 3a7 7 0 0 0 10 12Z" }))],
    rot: ["Rot", (t) => svg("svg", { viewBox: "0 0 26 24", width: t, height: t }, svg("circle", { cx: 9, cy: 15, r: 7, class: "trace" }), svg("circle", { cx: 19, cy: 8, r: 4.5, class: "trace" }), svg("circle", { cx: 21, cy: 19, r: 2.5, class: "trace" }))],
    temperature: ["Température", (t) => svg("svg", { viewBox: "0 0 24 24", width: t, height: t }, svg("path", { d: "M9 4a3 3 0 0 1 6 0v10a5 5 0 1 1-6 0Z", class: "trace" }), svg("circle", { cx: 12, cy: 18, r: 2.6 }), svg("path", { d: "M12 17V8", class: "trace" }))],
    soin: ["Soin", (t) => svg("svg", { viewBox: "0 0 28 24", width: t * 1.15, height: t }, svg("g", { transform: "rotate(-35 14 12)" },
      svg("rect", { x: 1, y: 7, width: 26, height: 10, rx: 5 }), svg("rect", { x: 9.5, y: 7, width: 9, height: 10, class: "centre" })))],
    medicament: ["Médicament", (t) => svg("svg", { viewBox: "0 0 24 24", width: t, height: t }, svg("path", { d: "M5 12l7-7a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7-7Z", class: "trace" }), svg("path", { d: "M8.500 8.500l7 7-3.500 3.500a5 5 0 0 1-7-7Z" }))],
    jeu: ["Jeu", (t) => dessin24(t, ["rect", { x: 2.5, y: 12.5, width: 9, height: 9, rx: 1.5, class: "trace" }], ["rect", { x: 12.5, y: 12.5, width: 9, height: 9, rx: 1.5 }], ["path", { d: "M12 2l5.5 9h-11Z", class: "trace" }])],
    decouverte: ["Découverte", (t) => dessin24(t, ["circle", { cx: 10, cy: 10, r: 7, class: "trace" }], ["path", { d: "M15.5 15.5L21.5 21.5", class: "trace" }], ["path", { d: "M10 6l1.2 2.8L14 10l-2.8 1.2L10 14l-1.2-2.8L6 10l2.8-1.2Z" }])],
    bain: ["Bain", (t) => dessin24(t, ["path", { d: "M2.5 12.5h19v1.5a5.5 5.5 0 0 1-5.5 5.5H8a5.5 5.5 0 0 1-5.5-5.5Z" }], ["path", { d: "M5 12.5V5.5a2.5 2.5 0 0 1 5 0M7.5 19.5L6.5 21.5M16.5 19.5l1 2", class: "trace" }], ["circle", { cx: 14, cy: 8.5, r: 1.8 }], ["circle", { cx: 18, cy: 6, r: 1.3 }])],
    toilette: ["Toilette", (t) => dessin24(t, ["path", { d: "M5 21.5V8a4 4 0 0 1 8 0v3l2.2-1.8a2 2 0 0 1 2.9 2.7L14 17.5v4Z", class: "trace" }], ["path", { d: "M4 18h11v3.5H4Z" }], ["circle", { cx: 19, cy: 5, r: 2 }], ["circle", { cx: 15.5, cy: 3, r: 1.2 }])],
    cheveux: ["Cheveux", (t) => dessin24(t, ["path", { d: "M3 4h18v6H3Z" }], ["path", { d: "M4.5 10v10M8.3 10v8M12 10v10M15.8 10v8M19.5 10v10", class: "trace" }])],
    visage: ["Visage", (t) => dessin24(t, ["circle", { cx: 10.5, cy: 13, r: 8.5, class: "trace" }], ["circle", { cx: 7.5, cy: 11.5, r: 1.3 }], ["circle", { cx: 13.5, cy: 11.5, r: 1.3 }], ["path", { d: "M7 16q3.5 3 7 0", class: "trace" }], ["path", { d: "M20 1.5q3 4 3 5.5a3 3 0 0 1-6 0q0-1.5 3-5.5Z" }])],
    yeux: ["Yeux", (t) => dessin24(t, ["path", { d: "M1.5 12Q12 1.5 22.5 12 12 22.5 1.5 12Z", class: "trace" }], ["circle", { cx: 12, cy: 12, r: 3.8 }])],
    nez: ["Nez", (t) => dessin24(t, ["path", { d: "M13.5 2.5q-.5 6-5 11-2 2.5.5 4 1.5 1 3 0 2 2.5 4.5.5 1.5-1.5 0-3", class: "trace" }], ["circle", { cx: 11.5, cy: 15.5, r: 1.3 }])],
    oreilles: ["Oreilles", (t) => dessin24(t, ["path", { d: "M6 10a6.5 6.5 0 1 1 13 0c0 4-4 5-4.5 8.500a3.5 3.5 0 0 1-6.5 1", class: "trace" }], ["path", { d: "M9.5 10a3 3 0 1 1 6 0c0 2-2.5 2.5-2.5 4.5", class: "trace" }])],
    dents: ["Dents", (t) => dessin24(t, ["path", { d: "M2 15h20v3.500H2Z" }], ["path", { d: "M3.5 14.500v-7M6.5 14.500v-7M9.5 14.500v-7", class: "trace" }], ["circle", { cx: 14, cy: 8, r: 1.6 }], ["circle", { cx: 18, cy: 5, r: 1.2 }])],
    ongles: ["Ongles", (t) => dessin24(t, ["path", { d: "M6.5 22V9a5.5 5.5 0 0 1 11 0v13", class: "trace" }], ["path", { d: "M9 11.500V9a3 3 0 0 1 6 0v2.500q-3 1.5-6 0Z" }], ["path", { d: "M9.5 17h5", class: "trace" }])],
    genitales: ["Parties génitales", (t) => dessin24(t, ["path", { d: "M4 20Q2 6 20 4q1 17-13 14Z", class: "trace" }], ["path", { d: "M3 22Q7 13 15 9", class: "trace" }])],
    nombril: ["Nombril", (t) => dessin24(t, ["path", { d: "M5 2.500q3 9-1 19M19 2.500q-3 9 1 19", class: "trace" }], ["circle", { cx: 12, cy: 13, r: 2.6 }], ["path", { d: "M8.5 9.500q3.5-2.5 7 0", class: "trace" }])],
    creme: ["Crème", (t) => dessin24(t, ["path", { d: "M5 2.500h14l-2 13H7Z", class: "trace" }], ["path", { d: "M8.5 15.500h7V20h-7Z" }], ["path", { d: "M9 7.500h6", class: "trace" }])],
    promenade: ["Promenade", (t) => dessin24(t, ["path", { d: "M4 11h15a8 8 0 0 1-15 0Z" }], ["path", { d: "M4 11a7.5 7.5 0 0 1 7.5-8v8M19 11l1.5-4H23", class: "trace" }], ["circle", { cx: 7.5, cy: 20.5, r: 2 }], ["circle", { cx: 15.5, cy: 20.5, r: 2 }])],
    histoire: ["Histoire", (t) => dessin24(t, ["path", { d: "M3 4h18v12h-9l-5 5v-5H3Z", class: "trace" }], ["path", { d: "M7 8.5h10M7 12h6", class: "trace" }])],
    livre: ["Livre", (t) => dessin24(t, ["path", { d: "M12 6Q7 3 2 5v14q5-2 10 1Z" }], ["path", { d: "M12 6q5-3 10-1v14q-5-2-10 1Z", class: "trace" }])],
    ecran: ["Écran", (t) => dessin24(t, ["rect", { x: 2, y: 4, width: 20, height: 13, rx: 2, class: "trace" }], ["path", { d: "M10 7.5l5 3-5 3ZM8 20h8v1.5H8Z" }])],
    pot: ["Petit pot", (t) => dessin24(t, ["path", { d: "M3 9h18l-2.5 11h-13Z" }], ["path", { d: "M2 9h20M17 9q5-6 1-7", class: "trace" }])],
    visite: ["Visite médicale", (t) => dessin24(t, ["path", { d: "M5 3v6a5 5 0 0 0 10 0V3M3.5 3H7M13 3h3.5M10 14v2a5 5 0 0 0 9.5 1.5V13", class: "trace" }], ["circle", { cx: 19.5, cy: 10.5, r: 2.5 }])],
    etape: ["Moment important", (t) => dessin24(t, ["path", { d: "M5 22V3", class: "trace" }], ["path", { d: "M5 3h15l-4 5 4 5H5Z" }])],
    autre: ["Autre", (t) => dessin24(t, ["path", { d: "M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8Z", class: "trace" }])],
    joyeux: ["Joyeux", (t) => visage(t, ["circle", { cx: 8.5, cy: 10, r: 1.4 }], ["circle", { cx: 15.5, cy: 10, r: 1.4 }], ["path", { d: "M7.5 14q4.5 4.5 9 0", class: "trace" }])],
    rit: ["Rit", (t) => visage(t, ["path", { d: "M6.5 10.500l2-2 2 2M13.5 10.500l2-2 2 2", class: "trace" }], ["path", { d: "M7 13.500h10q-1 5-5 5t-5-5Z" }])],
    calme: ["Calme", (t) => visage(t, ["path", { d: "M6.5 9.500q2 2 4 0M13.5 9.500q2 2 4 0", class: "trace" }], ["path", { d: "M9 15.500q3 1.5 6 0", class: "trace" }])],
    calin: ["Câlin", (t) => dessin24(t, ["path", { d: "M12 21C3 14.5 2 10 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 2-1 6.5-10 13Z" }])],
    fatigue: ["Fatigué", (t) => visage(t, ["path", { d: "M6.5 9.500h4M13.5 9.500h4", class: "trace" }], ["ellipse", { cx: 12, cy: 15.5, rx: 2.2, ry: 2.8 }])],
    agite: ["Agité", (t) => visage(t, ["circle", { cx: 8.5, cy: 10, r: 1.4 }], ["circle", { cx: 15.5, cy: 10, r: 1.4 }], ["path", { d: "M6.5 16l2.2-2 2.2 2 2.2-2 2.2 2 2.2-2", class: "trace" }])],
    boude: ["Boude", (t) => visage(t, ["path", { d: "M6 7.500l4 2M18 7.500l-4 2", class: "trace" }], ["circle", { cx: 8.5, cy: 11.5, r: 1.2 }], ["circle", { cx: 15.5, cy: 11.5, r: 1.2 }], ["path", { d: "M8.5 17q3.5-2.5 7 0", class: "trace" }])],
    pleure: ["Pleure", (t) => visage(t, ["path", { d: "M6.5 9q2 1.8 4 0M13.5 9q2 1.8 4 0", class: "trace" }], ["ellipse", { cx: 12, cy: 16.5, rx: 3, ry: 2 }], ["path", { d: "M7.5 12v5M16.5 12v5", class: "trace" }])]
  };
  function logo(cle, taille) {
    const n = LOGOS[cle][1](taille);
    n.setAttribute("class", (n.getAttribute("class") || "") + " logo l-" + cle);
    n.setAttribute("aria-hidden", "true");
    return n;
  }
  const heures = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : ""); };

  const enfantsVus = () => doc.enfants.filter((e) => !horsVue.has(e.id));
  const siens = (enfant) => R.vivants(doc.evenements).filter((e) => e.enfantId === enfant.id && montre(e));
  const jourLong = (j) => j.toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long" });
  const phrase = (cle, b) => LOGOS[cle][0] + " : " + (cle === "sommeil" ? heures(b.sommeil) : cle === "temperature" ? b[cle] + " mesure(s), la plus haute " + degres(b.tempMax) : b[cle] + (cle === "biberon" ? ", " + b.ml + " ml" : ""));
  const bilanLu = (enfant, b, cles) => enfant.prenom + " : " + (cles.filter((c) => b[c]).map((c) => phrase(c, b)).join(", ") || "rien de noté");
  const estAujourdhui = (j) => +j === +R.decalerJour(new Date(), 0);
  /* Une feuille de détail, sans rien à enregistrer. */
  function ouvrirDetail(titre, contenu) {
    feuille.replaceChildren(el("form", { onsubmit: (ev) => ev.preventDefault() }, el("h1", { id: "feuille-titre", tabIndex: -1, autofocus: true }, titre), contenu,
      el("div", { className: "pied" }, bouton("Fermer", () => feuille.close()))));
    if (!feuille.open) feuille.showModal();
    feuille.scrollTop = 0;
  }

  /* Le filtre s'ouvre à part, pour laisser la place à la vue. Il sert aussi de légende. */
  const logoDuMois = () => logoMois || choisisVus()[0] || ORDRE_FILTRE.find(vu);
  const choisisVus = () => ORDRE.filter((c) => logosVus.has(c));
  /* Le rot n'est pas montré au départ : il reste noté, et lisible dans le détail du repas. */
  const visibles = () => logosVus.size ? choisisVus() : toutVoir ? ORDRE : ORDRE_DEPART;
  /* Les logos d'une saisie qui passent le filtre. Aucun : la saisie est cachée. */
  const clesVues = (e, changements) => R.logosDe(e).concat(logosVus.has("lange") && e.type === "couche" ? ["lange"] : [], logosVus.has("pot") && e.type === "pot" && (e.details.urine || e.details.selles) ? ["pot"] : [], changements.has(e.id) ? ["marque"] : [])
    .filter((c) => visibles().includes(c));
  function ouvrirLegende() {
    const auMois = mode === "mois";
    const presses = [], montrer = () => presses.forEach(([b, cle]) => b.setAttribute("aria-pressed", String(auMois ? logoDuMois() === cle : typeof cle === "string" ? logosVus.has(cle) : !logosVus.size && toutVoir === cle)));
    /* Jour, semaine et liste : on coche autant de logos qu'on veut, la feuille reste ouverte. « cle » vaut vrai pour tout, faux pour la vue de départ. */
    const toucher = (cle) => () => {
      if (auMois) { logoMois = cle; feuille.close(); }
      else if (typeof cle !== "string") { logosVus.clear(); toutVoir = cle; }
      else if (!logosVus.delete(cle)) logosVus.add(cle);
      montrer(); afficher();
    };
    const un = (cle, nom, dessin) => { const b = el("button", { type: "button", className: "puce-logo", onclick: toucher(cle) }, dessin, el("span", {}, nom)); presses.push([b, cle]); return b; };
    ouvrirDetail("Que montrer ?", el("div", { className: "pile" }, !auMois && el("p", { className: "doux" }, "Touche un ou plusieurs logos."), el("div", { className: "legende" }, !auMois && [vu("rot") && un(false, "Tout sauf rot", el("strong", { "aria-hidden": "true" }, "✱")), un(!vu("rot") ? false : true, "Tout", el("strong", { "aria-hidden": "true" }, "✱+"))],
      ORDRE_FILTRE.filter(vu).filter((c) => c !== "pot" || doc.enfants.some((e) => e.proprete) || doc.evenements.some((e) => e.type === "pot" && !e.suivi.supprimeLe)).map((c) => un(c, LOGOS[c][0], logo(c, 26)))),
    auMois && el("p", { className: "doux" }, "Le mois montre un type à la fois, pour rester lisible."),
    lien("Que veut dire chaque logo ?", () => { feuille.close(); ouvrirAide(); })));
    montrer();
  }

  /* Un logo suivi de sa valeur. « largeur » est une estimation, pour savoir ce qui tient dans la case. */
  const ORDRE_TOUT = ["biberon", "tetee", "marque", "temperature", "medicament", "soin", "visite", "etape", "peau", "pipi", "caca", "sommeil", "lange", "pot", "rot", ...R.HYGIENE, ...R.THEMES.loisir.principaux, ...R.HUMEURS];
  let ORDRE = ORDRE_TOUT, ORDRE_DEPART = [];
  /* À refaire quand les thèmes suivis changent : les filtres ne gardent pas un logo qui n'est plus proposé. */
  function reglerThemes() {
    ORDRE = ORDRE_TOUT.filter(vu);
    ORDRE_DEPART = ORDRE.filter((c) => c !== "rot");
    for (const c of [...logosVus]) if (!vu(c)) logosVus.delete(c);
    if (logoMois && !vu(logoMois)) logoMois = null;
  }
  function valeur(cle, b, court) {
    if (cle === "sommeil") return b.sommeil < 3600000 ? "<1h" : Math.round(b.sommeil / 3600000) + "h";
    if (cle === "temperature") return b.tempMax.toFixed(1).replace(".", ",") + (court ? "" : "°");
    if (cle === "biberon" && !court) return b.ml + " ml";
    return String(b[cle]);
  }
  function remplir(cles, b, largeur, lignes, taille) {
    const items = cles.filter((c) => b[c]).map((c) => { const v = c === "biberon" && largeur < 70 ? String(b.ml) : valeur(c, b); return { c, v, l: taille + 8 + v.length * 7 }; });
    const tient = (n) => {
      let ligne = 1, x = 0;
      const ls = items.slice(0, n).map((i) => i.l).concat(n < items.length ? [22] : []);
      for (const l of ls) { if (x && x + l > largeur) { ligne++; x = 0; } x += l; }
      return ligne <= lignes;
    };
    let n = items.length;
    while (n > 0 && !tient(n)) n--;
    return el("span", { className: "items", "aria-hidden": "true" }, items.slice(0, n).map((i) => el("span", { className: "item" }, logo(i.c, taille), i.v)),
      n < items.length && el("span", { className: "item plus" }, "+" + (items.length - n)));
  }
  const enTeteEnfant = (enfant) => el("div", { className: "nom-colonne c-" + enfant.couleur }, badge(enfant), el("strong", {}, enfant.prenom));

  /* Journée : les 24 heures occupent la hauteur disponible, une colonne par enfant.
     Les événements trop proches pour être séparés forment un groupe, que l'on touche pour le détail. */
  function vueJour(largeur, hauteur) {
    const maintenant = new Date();
    const fin = R.decalerJour(jourVu, 1);
    const enfants = enfantsVus();
    const lCol = (largeur - 30) / enfants.length - 4;
    const taille = hauteur < 520 || lCol < 80 ? 17 : 21, pas = taille + 2;
    const HAUT = 50, h24 = hauteur - HAUT - 8;
    const px = h24 / 24;
    const y = (t) => { const d = new Date(t); return t <= +jourVu ? 0 : t >= +fin ? h24 : (d.getHours() + d.getMinutes() / 60) * px; };
    const placer = (n, haut, h) => { n.style.top = haut + "px"; if (h) n.style.height = h + "px"; return n; };

    const colonnes = enfants.map((enfant) => {
      const evts = siens(enfant).sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut));
      const b = R.bilanJour(evts, jourVu, maintenant);
      const changements = new Set(R.changementsLait(evts).map((c) => c.id));
      const piste = placer(el("div", { className: "piste" }), 0, h24);
      piste.style.backgroundSize = "100% " + px * 3 + "px";
      const groupes = [], barresHumeur = [];
      for (const e of evts) {
        const t = Date.parse(e.debut);
        const nom = enfant.prenom + ", " + heure(e.debut) + ", " + texte(e).filter(Boolean).join(", ");
        if (e.type === "sommeil") {
          const f = e.fin ? Date.parse(e.fin) : +maintenant;
          if (f <= +jourVu || t >= +fin || (logosVus.size && !logosVus.has("sommeil"))) continue;
          const haut = Math.min(y(t), h24 - 8), h = Math.max(8, y(f) - haut);
          piste.append(placer(el("button", { type: "button", className: "dodo", "aria-label": nom, title: nom, onclick: () => corriger(e) }, h >= 15 && logo("sommeil", 11)), haut, h));
          continue;
        }
        if (e.type === "humeur") {
          const f = R.finVue(e, maintenant);
          if (t < +fin && (f > +jourVu || t >= +jourVu) && (!logosVus.size || logosVus.has(e.details.humeur))) barresHumeur.push([e, y(t), y(f), nom]);
          continue;
        }
        if (t < +jourVu || t >= +fin) continue;
        const cles = clesVues(e, changements);
        if (!cles.length) continue;
        const haut = Math.min(y(t), h24 - pas), g = groupes[groupes.length - 1];
        if (g && haut < g.haut + pas) { g.evts.push(e); g.noms.push(nom); g.cles.push(...cles); } else groupes.push({ haut, evts: [e], noms: [nom], cles });
      }
      poserHumeurs(barresHumeur, h24, (e, haut, long, dessin) => {
        const nom = barresHumeur.find((b) => b[0] === e)[3];
        piste.append(placer(el("button", { type: "button", className: "humeur h-" + e.details.humeur, "aria-label": nom, title: nom, onclick: () => corriger(e) }, dessin), haut, long));
      });
      const places = Math.max(1, Math.floor((lCol - 16 - (barresHumeur.length ? 17 : 0)) / pas));
      for (const g of groupes) {
        const nombre = new Map();
        for (const c of g.cles) nombre.set(c, (nombre.get(c) || 0) + 1);
        const tri = ORDRE.filter((c) => nombre.has(c));
        const montres = tri.length > places ? tri.slice(0, places - 1) : tri;
        const nom = g.noms.join(" ; ");
        piste.append(placer(el("button", { type: "button", className: "evt", "aria-label": nom, title: nom,
          onclick: () => g.evts.length === 1 ? corriger(g.evts[0]) : ouvrirDetail(enfant.prenom + ", " + heure(g.evts[0].debut) + " à " + heure(g.evts[g.evts.length - 1].debut), el("div", { className: "jour" }, g.evts.map(ligne))) },
        montres.map((c) => el("span", { className: "marque" }, logo(c, taille), nombre.get(c) > 1 && el("sup", {}, String(nombre.get(c))))),
        montres.length < tri.length && el("strong", { className: "plus" }, "+" + (tri.length - montres.length))), g.haut, pas));
      }
      if (+maintenant >= +jourVu && +maintenant < +fin) piste.append(placer(el("div", { className: "maintenant" }), y(+maintenant)));
      return el("section", { className: "colonne c-" + enfant.couleur, "aria-label": bilanLu(enfant, b, visibles()) }, enTeteEnfant(enfant), remplir(logosVus.size ? choisisVus() : ["biberon", "tetee", "sommeil"].filter(vu), b, lCol, 1, 13), piste);
    });
    const tous = px * 3 >= 14 ? 3 : 6;
    const regle = el("div", { className: "regle", "aria-hidden": "true" }, Array.from({ length: 24 / tous + 1 }, (_, i) => placer(el("span", {}, i * tous + "h"), HAUT + i * tous * px)));
    return el("div", { className: "journee" }, regle, colonnes);
  }

  const allerAuJour = (jour) => () => { mode = "jour"; jourVu = jour; afficher(); };
  const lundiDe = (j) => R.decalerJour(j, -((j.getDay() + 6) % 7));

  /* Semaine : une ligne par jour, une colonne par enfant. */
  function vueSemaine(largeur, hauteur) {
    const maintenant = new Date(), enfants = enfantsVus(), lundi = lundiDe(jourVu);
    const lCol = (largeur - 34) / enfants.length - 6, hLigne = (hauteur - 32) / 7 - 4;
    const taille = hLigne >= 74 && lCol >= 120 ? 18 : 14;
    const cles = visibles();
    const parEnfant = enfants.map((e) => siens(e));
    const grille = el("div", { className: "semaine" }, el("span", {}), enfants.map(enTeteEnfant), Array.from({ length: 7 }, (_, i) => {
      const j = R.decalerJour(lundi, i);
      const bilans = parEnfant.map((evts) => R.bilanJour(evts, j, maintenant));
      return el("button", { type: "button", className: "ligne-jour" + (estAujourdhui(j) ? " ici" : ""), disabled: j > maintenant, onclick: allerAuJour(j),
        "aria-label": jourLong(j) + ". " + enfants.map((e, k) => bilanLu(e, bilans[k], cles)).join(". ") },
      el("span", { className: "date" }, j.toLocaleDateString("fr-BE", { weekday: "narrow" }), el("strong", {}, String(j.getDate()))),
      bilans.map((b, k) => el("span", { className: "case-enfant c-" + enfants[k].couleur }, remplir(cles, b, lCol, Math.max(1, Math.floor(hLigne / (taille + 4))), taille))));
    }));
    grille.style.gridTemplateColumns = "30px repeat(" + enfants.length + ", minmax(0, 1fr))";
    return grille;
  }

  /* Mois : un seul calendrier, une ligne par enfant dans chaque case. */
  function vueMois(largeur, hauteur) {
    const maintenant = new Date(), enfants = enfantsVus(), cle = logoDuMois();
    const premier = new Date(jourVu.getFullYear(), jourVu.getMonth(), 1);
    const nombre = new Date(jourVu.getFullYear(), jourVu.getMonth() + 1, 0).getDate();
    const vides = (premier.getDay() + 6) % 7, semaines = Math.ceil((vides + nombre) / 7);
    const lCase = largeur / 7 - 9, hCase = (hauteur - 20) / semaines - 3;
    const hLigne = Math.max(12, Math.min(22, (hCase - 15) / enfants.length)), rond = Math.min(16, hLigne - 1);
    const lignes = Math.max(1, Math.floor((hCase - 15) / hLigne));
    const montres = enfants.length > lignes ? enfants.slice(0, Math.max(1, lignes - 1)) : enfants;
    const parEnfant = enfants.map((e) => siens(e));
    const grille = el("div", { className: "mois" },
      ["L", "M", "M", "J", "V", "S", "D"].map((j) => el("span", { className: "doux", "aria-hidden": "true" }, j)),
      Array.from({ length: vides }, () => el("span", {})),
      Array.from({ length: nombre }, (_, i) => {
        const j = R.decalerJour(premier, i);
        const bilans = parEnfant.map((evts) => R.bilanJour(evts, j, maintenant));
        return el("button", { type: "button", className: "case" + (estAujourdhui(j) ? " ici" : ""), disabled: j > maintenant, onclick: allerAuJour(j),
          "aria-label": jourLong(j) + ". " + enfants.map((e, k) => bilanLu(e, bilans[k], [cle])).join(". ") },
        el("span", { className: "date" }, String(i + 1)),
        montres.map((e, k) => {
          if (!bilans[k][cle]) return el("span", { className: "part" });
          const v = valeur(cle, bilans[k], true);
          /* Le logo rétrécit pour tenir ; sur une case trop étroite, il laisse sa place à la valeur. */
          const taille = Math.floor(Math.min(18, hLigne - 1, lCase - rond - 4 - v.length * 7.5));
          return el("span", { className: "part c-" + e.couleur + (lCase < rond + 2 + v.length * 7.5 ? " serre" : ""), "aria-hidden": "true" }, el("span", { className: "initiale" }, Array.from(e.prenom.trim())[0].toUpperCase()), taille >= 10 && logo(cle, taille), v);
        }),
        j <= maintenant && enfants.length > montres.length && el("span", { className: "part", "aria-hidden": "true" }, "+" + (enfants.length - montres.length)));
      }));
    grille.style.setProperty("--ligne", hLigne + "px");
    grille.style.gridTemplateRows = "16px repeat(" + semaines + ", minmax(0, 1fr))";
    return grille;
  }

  function navigation() {
    const aujourdhui = R.decalerJour(new Date(), 0);
    const an = jourVu.getFullYear(), mo = jourVu.getMonth(), lundi = lundiDe(jourVu);
    const court = (d) => d.toLocaleDateString("fr-BE", { day: "numeric", month: "short" });
    const p = {
      jour: { titre: jourVu.toLocaleDateString("fr-BE", { weekday: "short", day: "numeric", month: "short" }), avant: R.decalerJour(jourVu, -1), apres: R.decalerJour(jourVu, 1) },
      semaine: { titre: court(lundi) + " – " + court(R.decalerJour(lundi, 6)), avant: R.decalerJour(lundi, -7), apres: R.decalerJour(lundi, 7) },
      mois: { titre: jourVu.toLocaleDateString("fr-BE", { month: "long", year: "numeric" }), avant: new Date(an, mo - 1, 1), apres: new Date(an, mo + 1, 1) }
    }[mode];
    const vers = (d) => () => { jourVu = d; afficher(); };
    return el("div", { className: "navigation" },
      el("button", { type: "button", className: "bouton", "aria-label": "Précédent", onclick: vers(p.avant) }, "‹"),
      p.apres <= aujourdhui ? el("button", { type: "button", className: "periode", onclick: vers(aujourdhui) }, el("strong", {}, p.titre), el("span", {}, "Revenir à aujourd'hui"))
        : el("div", { className: "periode" }, el("strong", {}, p.titre)),
      el("button", { type: "button", className: "bouton", "aria-label": "Suivant", disabled: p.apres > aujourdhui, onclick: vers(p.apres) }, "›"),
      boutonFiltre());
  }
  /* Le bouton montre les logos choisis : on voit que la vue est partielle. */
  function boutonFiltre() {
    const cles = mode === "mois" ? [logoDuMois()] : choisisVus(), place = cles.length > 3 ? 2 : 3;
    return el("button", { type: "button", className: "bouton filtre" + (cles.length ? " partiel" : ""), "aria-label": "Que montrer ? Actuellement : " + (cles.map((c) => LOGOS[c][0]).join(", ") || (toutVoir || !vu("rot") ? "tout" : "tout sauf les rots")), onclick: ouvrirLegende },
      cles.length ? cles.slice(0, place).map((c) => logo(c, cles.length > 1 ? 17 : 22)) : toutVoir ? "Tout" : "Filtre", cles.length > place && el("span", { className: "plus" }, "+" + (cles.length - place)), " ▾");
  }

  const zoneVue = el("div", { className: "zone-vue" });
  /* La vue se dessine selon la place réellement libre, donc après l'affichage du reste. */
  function dessinerVue() {
    if (vue !== "historique" || mode === "liste" || !zoneVue.isConnected) return;
    zoneVue.replaceChildren();
    if (!enfantsVus().length) { zoneVue.append(el("p", {}, "Choisis au moins un enfant.")); return; }
    zoneVue.append({ jour: vueJour, semaine: vueSemaine, mois: vueMois }[mode](zoneVue.clientWidth, zoneVue.clientHeight));
  }

  function ecranHistorique() {
    const parVue = choix("Vue", [["jour", "Jour"], ["semaine", "Semaine"], ["mois", "Mois"], ["liste", "Liste"]], mode, () => { mode = parVue.lire(); afficher(); });
    const enfants = doc.enfants.length > 1 && el("div", { className: "puces vus", role: "group", "aria-label": "Enfants affichés" }, doc.enfants.map((e) =>
      el("label", { className: "puce c-" + e.couleur }, el("input", { type: "checkbox", checked: !horsVue.has(e.id), onchange: (ev) => { if (ev.target.checked) horsVue.delete(e.id); else horsVue.add(e.id); afficher(); } }),
        badge(e), el("span", {}, e.prenom + (e.statut === "archive" ? " (archivé)" : "")))));
    return [el("header", { className: "tete" }, el("h1", { className: "cache" }, "Historique"),
      el("div", { className: "onglets" }, el("button", { type: "button", className: "bouton", "aria-label": "Retour", onclick: aller("accueil") }, "←"), parVue.noeud),
      enfants, mode !== "liste" && navigation()), mode === "liste" ? vueListe() : zoneVue];
  }

  function ligne(e) {
    const enfant = enfantDe(e.enfantId);
    const [principal, second] = texte(e);
    return el("button", { type: "button", className: "ligne", onclick: () => corriger(e) },
      el("time", {}, heure(e.debut)), badge(enfant),
      el("div", {}, el("strong", {}, principal), el("div", { className: "doux" }, [enfant.prenom, second, e.note].filter(Boolean).join(" · ")),
        e.ecartee && el("div", { className: "doux" }, "Autre version notée sur un autre téléphone : " + (e.ecartee.suivi.supprimeLe ? "supprimé" : quandCourt(e.ecartee) + ", " + enUneLigne(e.ecartee)))));
  }

  /* Dans la fiche d'un enfant : une seule ligne par saisie, coupée si elle est trop longue. Le détail s'ouvre au toucher. */
  function ligneCourte(e) {
    const [principal, second] = texte(e), suite = [second, e.note].filter(Boolean).join(" · ");
    return el("button", { type: "button", className: "ligne-courte" + (aLireEnEntier(e) ? " entier" : ""), title: [principal, suite].filter(Boolean).join(", "), onclick: () => corriger(e) },
      el("time", {}, heure(e.debut)), logo(R.logosDe(e).find(vu) || "lange", 18),
      el("span", {}, el("strong", {}, principal), suite && " ", suite && el("span", { className: "doux" }, suite)));
  }

  /* À la même minute, la dernière saisie notée passe devant ; les parties d'un repas restent dans leur ordre. */
  const plusRecent = R.plusRecent;

  /* Saisies rangées par jour, les plus récentes d'abord : [["2026-12-26", [...]], ...]. */
  function parJours(evts) {
    const parJour = new Map();
    for (const e of evts.slice().sort(plusRecent)) {
      const j = pourChamp(e.debut).slice(0, 10);
      if (!parJour.has(j)) parJour.set(j, []);
      parJour.get(j).push(e);
    }
    return Array.from(parJour);
  }

  function vueListe() {
    const toutes = R.vivants(doc.evenements).filter((e) => !horsVue.has(e.enfantId) && montre(e));
    const changements = new Set(enfantsVus().flatMap((e) => R.changementsLait(siens(e)).map((c) => c.id)));
    const liste = logosVus.size ? toutes.filter((e) => clesVues(e, changements).length) : toutes;
    const jours = parJours(liste);
    return el("div", { className: "pile" },
        el("div", { className: "navigation a-droite" }, boutonFiltre()),
        !liste.length && el("p", { className: "doux" }, toutes.length ? "Rien à montrer avec ce choix. Touche le bouton ci-dessus, puis « Tout »." : "Aucune saisie pour l'instant."),
        jours.slice(0, joursVisibles).map(([j, evts]) => el("section", { className: "jour" },
          el("h2", {}, new Date(j + "T12:00").toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long" })),
          el("p", { className: "doux" }, doc.enfants.filter((e) => evts.some((x) => x.enfantId === e.id && R.estRepas(x)))
            .map((e) => e.prenom + " : " + texteTotal(R.consommation(evts.filter((x) => x.enfantId === e.id)))).join(" · ")),
          evts.map(ligne))),
        jours.length > joursVisibles && bouton("Voir les jours précédents", () => { joursVisibles += 7; afficher(); }));
  }

  /* Réduit une photo à un petit carré, pris au milieu. L'image est redessinée : le lieu et la date cachés dans le fichier d'origine n'y sont plus. */
  async function reduirePhoto(fichier) {
    let image;
    try { image = await createImageBitmap(fichier); } catch (e) { throw new Error("Cette image ne peut pas être lue. Essaie avec une photo JPEG ou PNG."); }
    const cote = Math.min(image.width, image.height), toile = el("canvas", { width: 160, height: 160 }), t = toile.getContext("2d");
    t.fillStyle = "#fff"; t.fillRect(0, 0, 160, 160);
    t.drawImage(image, (image.width - cote) / 2, (image.height - cote) / 2, cote, cote, 0, 0, 160, 160);
    image.close();
    const url = toile.toDataURL("image/jpeg", 0.82);
    if (!R.photoValide(url)) throw new Error("Cette image ne peut pas être utilisée.");
    return url;
  }

  function choixPhoto(enfant, apercu) {
    let photo = (enfant && enfant.photo) || null;
    const erreur = el("p", { className: "erreur", role: "alert", hidden: true }), vue = el("span", { className: "apercu-photo" });
    const fichier = el("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = fichier.files[0];
      fichier.value = "";
      if (!f) return;
      erreur.hidden = true;
      try { photo = await reduirePhoto(f); } catch (e) { erreur.textContent = e.message; erreur.hidden = false; }
      montrer();
    } });
    const choisir = bouton("Choisir une photo", () => fichier.click()), retirer = lien("Retirer la photo", () => { photo = null; montrer(); });
    const montrer = () => { choisir.textContent = photo ? "Changer la photo" : "Choisir une photo"; retirer.hidden = !photo; vue.replaceChildren(badge(Object.assign({ prenom: "?" }, apercu(), { photo }), true)); };
    montrer();
    return { montrer, lire: () => photo, noeud: el("div", { className: "pile" }, el("div", { className: "ligne-photo" }, vue, choisir, retirer), fichier, erreur,
      el("p", { className: "doux" }, "Sans photo, un dessin suit l'âge de l'enfant. La photo est réduite et reste sur cet appareil. Elle entre aussi dans tes sauvegardes : elles montrent alors son visage.")) };
  }

  function ouvrirEnfant(enfant) {
    const pris = doc.enfants.map((e) => e.couleur);
    const prenom = el("input", { type: "text", maxLength: 40, autocomplete: "off", value: enfant ? enfant.prenom : "" });
    const naissance = el("input", { type: "date", value: (enfant && enfant.dateNaissance) || "" });
    const prevue = el("input", { type: "date", value: (enfant && enfant.datePrevue) || "" });
    const couleur = choix("Couleur", R.COULEURS.map((c) => [c, c[0].toUpperCase() + c.slice(1)]), enfant ? enfant.couleur : R.COULEURS.find((c) => !pris.includes(c)) || R.COULEURS[0]);
    const allaite = choix("Allaité ?", [["", "Non précisé"], ["oui", "Oui"], ["non", "Non"]], !enfant || typeof enfant.allaite !== "boolean" ? "" : enfant.allaite ? "oui" : "non");
    const laitDefaut = choix("Lait proposé d'abord au biberon", [["", "Comme la dernière fois"], ["maternel", "Maternel"], ["artificiel", "Artificiel (poudre)"]], (enfant && enfant.laitDefaut) || "");
    const photo = choixPhoto(enfant, () => ({ prenom: prenom.value.trim() || "?", couleur: couleur.lire(), dateNaissance: naissance.value || null }));
    const proprete = choix("Petit pot et propreté", [["", "Couches"], ["pot", "Petit pot et couches"], ["jour", "Propre le jour, couche la nuit"], ["propre", "Propre"]], (enfant && enfant.proprete) || "");
    const zonePropre = el("div", { className: "pile", hidden: !(enfant && enfant.proprete) }, proprete.noeud,
      el("p", { className: "doux" }, "« Propre » retire les couches, les pipis et les cacas à noter pour cet enfant. Rien n'est effacé, et tu peux revenir en arrière quand tu veux."));
    const ajouterPot = bouton("Ajouter : petit pot et propreté", () => { zonePropre.hidden = false; ajouterPot.hidden = true; });
    ajouterPot.hidden = !zonePropre.hidden;
    /* Les réglages d'un thème non suivi gardent leur valeur, sans être montrés. */
    const zoneRepas = el("div", { className: "pile", hidden: !themeVu("repas") }, allaite.noeud,
      el("p", { className: "doux" }, "« Non » propose le biberon et masque la tétée. Tu peux changer ce réglage à tout moment."), laitDefaut.noeud);
    laitDefaut.noeud.hidden = !vu("biberon");
    if (!themeVu("couche")) ajouterPot.hidden = zonePropre.hidden = true;
    for (const n of [prenom, naissance, couleur.noeud]) n.addEventListener("change", photo.montrer);
    ouvrir(enfant ? "Réglages de " + enfant.prenom : "Ajouter un enfant", el("div", { className: "pile" },
      champ("Prénom", prenom), photo.noeud, couleur.noeud, zoneRepas, ajouterPot, zonePropre, enfant && (vu("soin") || vu("medicament")) && reglagePrevus(enfant),
      champ("Date de naissance (facultatif)", naissance),
      champ("Date prévue de l'accouchement, si né avant terme (facultatif)", prevue),
      enfant && bouton(enfant.statut === "actif" ? "Archiver (garde l'historique)" : "Réactiver", () => essayer(async () => {
        await appliquer([{ collection: "enfants", objet: reviser(doc.enfants.find((e) => e.id === enfant.id), { statut: enfant.statut === "actif" ? "archive" : "actif" }) }]);
        feuille.close();
      })),
      enfant && el("p", { className: "doux" }, enfant.statut === "actif" ? "Archiver retire l'enfant de l'accueil et des nouvelles saisies, sans rien effacer. Son historique reste visible, et tu peux le réactiver ici à tout moment."
        : "Cet enfant est archivé : son historique reste visible. Réactiver le remet sur l'accueil."),
      enfant && bouton("Supprimer définitivement…", () => ouvrirSuppression(enfant), "danger")),
    async () => {
      const champs = { prenom: prenom.value.trim(), couleur: couleur.lire(), photo: photo.lire(), proprete: proprete.lire() || null, allaite: { oui: true, non: false }[allaite.lire()] ?? null, laitDefaut: laitDefaut.lire() || null, dateNaissance: naissance.value || null, datePrevue: prevue.value || null };
      /* Un nouvel enfant reprend ce que les autres ont en commun : leurs habitudes et leurs heures. */
      if (!enfant && actifs().length) {
        const [premier, ...autres] = actifs();
        champs.habitudes = familialesDe(premier).filter((h) => autres.every((e) => familialesDe(e).some((x) => R.memeHabitude(x, h))));
        champs.plages = memesHeures().find((g) => g.length === actifs().length) ? premier.plages || null : null;
      }
      if (!champs.prenom) throw new Error("Indique un prénom.");
      const objet = enfant ? reviser(doc.enfants.find((e) => e.id === enfant.id), champs)
        : Object.assign({ id: R.nouvelId("enf"), fratrieId: doc.fratries[0] ? doc.fratries[0].id : null, statut: "actif", ordre: Math.max(0, ...doc.enfants.map((e) => e.ordre || 0)) + 1 }, champs, { suivi: R.suiviNeuf(meta, new Date()) });
      const surIci = !enfant && habitudesIci().map((h) => actifs().length && actifs().every((e) => h.enfants.includes(e.id)) ? Object.assign({}, h, { enfants: [...h.enfants, objet.id] }) : h);
      await appliquer([{ collection: "enfants", objet }], surIci && surIci.length ? Object.assign({}, meta, { habitudes: surIci }) : undefined);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    });
  }

  /* Suppression définitive : on annonce ce qui part, on propose une sauvegarde, et il faut taper le prénom. */
  function ouvrirSuppression(enfant) {
    /* Tout part, même ce qui appartient à un thème non suivi. */
    const combien = R.vivants(doc.evenements).filter((e) => e.enfantId === enfant.id).length;
    const prenom = el("input", { type: "text", autocomplete: "off", maxLength: 60 });
    const fait = el("p", { role: "status", hidden: true }, "✓ Sauvegarde faite.");
    const simple = (t) => t.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr").normalize("NFC");
    ouvrir("Supprimer " + enfant.prenom, el("div", { className: "pile" },
      el("p", {}, el("strong", {}, "Cette action ne peut pas être annulée. "), (combien > 1 ? "Ses " + combien + " saisies seront effacées" : combien ? "Sa seule saisie sera effacée" : "Aucune saisie n'est notée. Sa fiche sera effacée") + ", avec ses soins prévus et ses habitudes."),
      el("p", { className: "doux" }, "Les autres enfants ne changent pas." + (enfant.statut === "actif" ? " Pour le retirer seulement de l'accueil, ferme cette page et choisis « Archiver »." : "")),
      bouton("Faire d'abord une sauvegarde", async () => { const avant = meta.derniereSauvegarde; await exporter(); fait.hidden = meta.derniereSauvegarde === avant; }), fait,
      el("p", { className: "doux" }, "Les fichiers de sauvegarde contiennent encore cet enfant. L'app ne peut pas les effacer : c'est à toi de les garder ou de les supprimer."),
      champ("Pour confirmer, tape le prénom : " + enfant.prenom, prenom)), async () => {
      if (simple(prenom.value) !== simple(enfant.prenom)) throw new Error("Le prénom ne correspond pas. Rien n'a été effacé.");
      /* On repart de ce qui est enregistré, au cas où l'app serait ouverte ailleurs sur cet appareil. */
      await recharger();
      const neuf = R.supprimerEnfant(doc, enfant.id, meta, new Date());
      await stockage.remplacer(neuf, meta);
      doc = neuf;
      ecartes.delete(enfant.id);
      afficher();
      annoncer(enfant.prenom + " : toutes les données sont effacées de l'app.");
    }, { action: "Supprimer", classe: "danger" });
  }

  function ouvrirSoin(m) {
    const genre = choix("Type", Object.entries(GENRES), m ? m.genre : "medicament");
    const nom = el("input", { type: "text", maxLength: 60, autocomplete: "off", value: m ? m.nom : "" });
    const qui = choix("Pour qui ?", [["", "Tous"], ...doc.enfants.filter((e) => e.statut === "actif" || m && m.enfantId === e.id).map((e) => [e.id, e.prenom])], (m && m.enfantId) || "");
    const actuel = () => doc.soins.find((x) => x.id === m.id);
    const ranger = (objet) => appliquer([{ collection: "soins", objet }]);
    ouvrir(m ? "Modifier : " + m.nom : "Ajouter un soin ou un médicament", el("div", { className: "pile" }, genre.noeud, champ("Nom", nom), qui.noeud), async () => {
      const champs = { genre: genre.lire(), nom: nom.value.trim(), enfantId: qui.lire() || null };
      if (!champs.nom) throw new Error("Indique un nom.");
      if (doc.soins.some((x) => !x.suivi.supprimeLe && (!m || x.id !== m.id) && x.enfantId === champs.enfantId && R.memeSoin(x, champs))) throw new Error("Ce nom est déjà dans ta liste.");
      await ranger(m ? reviser(actuel(), champs) : Object.assign({ id: R.nouvelId("soi") }, champs, { suivi: R.suiviNeuf(meta, new Date()) }));
    }, { supprimer: m && (async () => {
      await ranger(reviser(actuel(), { supprimeLe: R.versIso(new Date()) }));
      annoncer("Retiré de la liste. Ce qui est déjà noté reste.", () => essayer(() => ranger(reviser(actuel(), { supprimeLe: null }))));
    }) });
  }

  const QUALITES = ["Parent", "Mère", "Père", "Mamy", "Papy", "Tante", "Oncle", "Marraine", "Parrain", "Amie", "Ami", "Babysitter", "Garde d'enfants", "Puéricultrice", "Puériculteur"];
  const nomComplet = (p, ...details) => {
    const suite = [p.qualite, ...details].filter(Boolean).join(", ");
    return p.nom + (suite ? " (" + suite + ")" : "");
  };

  function saisieQualite(valeur) {
    const qualite = el("input", { type: "text", maxLength: 40, autocomplete: "off", value: valeur || "", oninput: () => suivre() });
    const choisie = (q) => R.cleNom(qualite.value) === R.cleNom(q);
    const puces = QUALITES.map((q) => el("button", { type: "button", className: "bouton", onclick: () => { qualite.value = choisie(q) ? "" : q; suivre(); } }, q));
    const suivre = () => puces.forEach((b, i) => b.setAttribute("aria-pressed", String(choisie(QUALITES[i]))));
    suivre();
    return { lire: () => qualite.value.trim() || null, noeud: el("div", { className: "pile" },
      el("div", { className: "champ" }, el("span", {}, "Qui est cette personne pour les enfants ? (facultatif)"), el("div", { className: "puces" }, puces)),
      champ("Ou avec tes mots", qualite)) };
  }
  const PROFILS = {
    permanent: ["Responsable permanent", "Voit tout, note tout et règle l'app, tout le temps. Seul un admin donne des droits."],
    proche: ["Proche régulier", "Voit tout et note tout, sans limite de durée. Ne change pas les réglages."],
    garde: ["Garde temporaire", "Voit les 6 heures d'avant, puis tout ce qui se passe pendant la garde. L'app se bloque à la fin, jusqu'à ce qu'un parent redonne des heures."],
    lecture: ["Lecture seule", "Voit tout, sans rien noter."],
    admin: ["Admin", "Comme un responsable permanent, et donne aussi les droits."]
  };
  const heuresGarde = (libelle, valeur) => {
    const n = nombre(libelle, valeur, 1);
    return { noeud: n.noeud, lire() { const h = n.lire(); if (!Number.isInteger(h) || h < 1 || h > 168) throw new Error("Une garde dure de 1 à 168 heures."); return h; } };
  };
  const deQui = (ids) => new Intl.ListFormat("fr").format(ids.map(enfantDe).filter(Boolean).map((e) => e.prenom));
  /* Droits proposés : ceux que la personne qui utilise ce téléphone peut donner. Sans admin, seulement une garde. */
  function saisieDroits(d, avecAdmin) {
    const cles = Object.keys(PROFILS).filter((c) => (c !== "admin" || avecAdmin) && (estAdmin() || c === "garde"));
    const explique = el("p", { className: "doux" }), heures = heuresGarde(d && d.jusqua ? (d.fini ? "Heures à redonner" : "Heures à ajouter") : "Durée de la garde, en heures", d && d.jusqua ? null : 6);
    const c = choix("Ses droits", cles.map((k) => [k, PROFILS[k][0]]), d ? d.profil : cles[0], () => suivre());
    const deja = d && d.enfants, qui = actifs().map((e) => ({ id: e.id, c: coche(e.prenom, !deja || deja.includes(e.id)) }));
    const partage = el("div", { role: "group", "aria-label": "Enfants partagés" }, el("span", { className: "doux" }, "Enfants partagés"), qui.map((q) => q.c.noeud),
      el("p", { className: "doux" }, "Les autres enfants n'apparaissent pas sur son téléphone. Une note qui cite un autre prénom est transmise telle quelle."));
    const auChoix = () => (qui.length > 1 || !!deja) && ["proche", "garde", "lecture"].includes(c.lire());
    const suivre = () => { partage.hidden = !auChoix(); explique.textContent = PROFILS[c.lire()][1] + (d && d.jusqua && c.lire() === "garde" ? " " + (d.fini ? "Terminée le " : "Prévue jusqu'au ") + quandCourt({ debut: d.jusqua }) + "." : ""); heures.noeud.hidden = c.lire() !== "garde"; };
    suivre();
    return { noeud: el("div", { className: "pile questions" }, c.noeud, explique, partage, heures.noeud),
      /* null : tous les enfants, y compris ceux ajoutés plus tard. */
      enfants() {
        if (!auChoix()) return null;
        const oui = qui.filter((q) => q.c.lire()).map((q) => q.id), caches = (deja || []).filter((id) => !qui.some((q) => q.id === id) && enfantDe(id));
        if (!oui.length) throw new Error("Choisis au moins un enfant à partager.");
        return oui.length === qui.length && !(deja && qui.length < 2) ? null : [...oui, ...caches];
      },
      profil: () => c.lire(),
      /* null : la garde en cours ne change pas. */
      heures: () => c.lire() !== "garde" ? null : d && d.jusqua && !heures.noeud.querySelector("input").value.trim() ? null : heures.lire() };
  }
  const droitsLus = (p) => { const d = droitsDe(p); return PROFILS[d.profil][0].toLowerCase() + (d.jusqua ? d.fini ? ", terminée" : " jusqu'au " + quandCourt({ debut: d.jusqua }) : "") + (d.enfants ? ", pour " + (deQui(d.enfants) || "aucun enfant") : ""); };
  /* Une fiche d'avant 0.11.0 n'a pas de suivi. */
  /* « enfants » : les seuls enfants partagés, null pour tous, ou rien pour ne pas changer ce choix. */
  function objetsAcces(personneId, profil, heures, enfants) {
    const siens = doc.acces.filter((a) => a.personneId === personneId), le = new Date(), partage = enfants === undefined ? {} : { enfantIds: enfants };
    if (!siens.length) return [{ collection: "acces", objet: Object.assign({ id: R.nouvelId("acc"), personneId, portee: "tout", fratrieIds: [] }, R.accesPour(profil, heures, null, le), partage, { suivi: R.suiviNeuf(meta, le) }) }];
    return siens.map((a) => [a, Object.assign(profil === "garde" && heures === null ? {} : R.accesPour(profil, heures, a, le), partage)]).filter(([a, n]) => Object.keys(n).some((k) => R.stable(a[k] || null) !== R.stable(n[k] || null)))
      .map(([a, n]) => ({ collection: "acces", objet: a.suivi ? reviser(a, n) : Object.assign({}, a, n, { suivi: R.suiviNeuf(meta, le) }) }));
  }
  const SANS_RESEAU = "Il n'y a pas de serveur : un changement de droits n'arrive sur l'autre téléphone qu'au prochain échange. La fin d'une garde, elle, agit seule, d'après l'heure de ce téléphone. Rien n'empêche une capture d'écran.";

  function ouvrirResponsable(p) {
    const qualite = saisieQualite(p.qualite), droitsChoisis = saisieDroits(droitsDe(p), true);
    const nom = el("input", { type: "text", maxLength: 40, autocomplete: "off", value: p.nom });
    const allaite = choix("Allaite ?", [["", "Non précisé"], ["oui", "Oui"], ["non", "Non"]], p.allaite === true ? "oui" : p.allaite === false ? "non" : "");
    const actuel = () => doc.personnes.find((x) => x.id === p.id);
    const ranger = (objet) => appliquer([{ collection: "personnes", objet }]);
    ouvrir("Modifier " + p.nom, el("div", { className: "pile" }, champ("Nom", nom),
      qualite.noeud, droitsChoisis.noeud,
      el("p", { className: "doux" }, SANS_RESEAU), vu("tetee") && allaite.noeud,
      vu("tetee") && vu("biberon") && el("p", { className: "doux" }, "Sur l'appareil de cette personne, « Oui » choisit d'avance la tétée et « Non » le biberon. L'autre bouton reste à côté.")), async () => {
      if (!nom.value.trim()) throw new Error("Indique un nom.");
      const profil = droitsChoisis.profil(), heures = droitsChoisis.heures();
      if (profil !== "admin" && !R.admins(doc).some((x) => x.id !== p.id)) throw new Error("Il faut au moins un responsable avec l'accès admin.");
      const objet = reviser(actuel(), { nom: nom.value.trim(), qualite: qualite.lire(), allaite: { oui: true, non: false }[allaite.lire()] ?? null });
      await appliquer([{ collection: "personnes", objet }, ...objetsAcces(p.id, profil, heures, droitsChoisis.enfants())]);
    }, { supprimer: p.id !== responsable().id && (async () => {
      await ranger(reviser(actuel(), { supprimeLe: R.versIso(new Date()) }));
      annoncer(p.nom + " : retiré. Son téléphone le saura au prochain échange.", () => essayer(() => ranger(reviser(actuel(), { supprimeLe: null }))));
    }) });
  }

  function ajouterResponsable() {
    return essayer(async () => {
      const pris = doc.personnes.map((p) => p.nom);
      let n = responsables().length + 1;
      while (pris.includes("Responsable " + n)) n++;
      const p = R.nouvelleResponsable(R.nouvelId("per"), n, meta, new Date());
      await appliquer([{ collection: "personnes", objet: p },
        { collection: "acces", objet: { id: R.nouvelId("acc"), personneId: p.id, role: "edition", portee: "tout", fratrieIds: [], suivi: R.suiviNeuf(meta, new Date()) } }]);
      ouvrirResponsable(p);
    });
  }

  /* ---------- Installation ---------- */

  /* Dessins proches des boutons à chercher dans Safari. */
  const signe = (...formes) => { const n = dessin24(26, ...formes.map((d) => ["path", { d, class: "trace" }])); n.setAttribute("class", "logo"); n.setAttribute("aria-hidden", "true"); return n; };
  const signePartager = () => signe("M8 9H5v12h14V9h-3", "M12 15V3M8 7l4-4 4 4");
  const signeAjouter = () => signe("M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3Z", "M12 8v8M8 12h8");

  async function installer() {
    if (!I.direct()) return ouvrirEtapes();
    if (!(await I.demander())) annoncer("L'app n'est pas installée. Tu retrouves ce bouton dans les réglages.");
    afficher();
  }

  function ouvrirEtapes() {
    const etape = (texte, dessin) => el("li", {}, el("span", {}, texte), dessin);
    const deja = doc.enfants.length > 0;
    const liste = (...etapes) => el("ol", { className: "etapes" }, etapes);
    if (I.appareil === "iphone") {
      return ouvrirDetail("Installer sur iPhone ou iPad", el("div", { className: "pile" },
        deja && el("section", { className: "bloc" }, el("h2", {}, "1. Garde d'abord tes données"),
          el("p", {}, "L'app installée commence vide : elle ne voit pas ce que tu as noté ici. Fais une sauvegarde et choisis « Enregistrer dans Fichiers »."),
          peutRegler() && !codeAdmin() ? bouton("Faire une sauvegarde", exporter, "principal") : el("p", { className: "doux" }, "Un responsable admin peut la faire dans les réglages.")),
        el("section", { className: "bloc" }, el("h2", {}, (deja ? "2. " : "") + "Ajoute l'app"), liste(
          etape("Ouvre cette page dans Safari."),
          etape("Touche Partager. Si tu ne vois pas ce bouton, touche d'abord « ••• ».", signePartager()),
          etape("Fais défiler, puis touche « Sur l'écran d'accueil ». Ce choix est parfois derrière « Afficher plus ».", signeAjouter()),
          etape("Si « Ouvrir comme app web » est proposé, laisse-le activé. Touche « Ajouter »."))),
        deja && el("section", { className: "bloc" }, el("h2", {}, "3. Reprends tes données"), liste(
          etape("Ouvre l'app avec sa nouvelle icône."),
          etape("Touche « Restaurer une sauvegarde » et choisis le fichier."),
          etape("Ensuite, utilise toujours l'icône : ce que tu notes dans Safari reste à part.")))));
    }
    const android = I.appareil === "android";
    return ouvrirDetail("Installer l'app", el("div", { className: "pile" },
      el("section", { className: "bloc" }, android
        ? liste(etape("Ouvre cette page dans Chrome."), etape("Touche le menu ⋮, en haut à droite."), etape("Touche « Installer l'application » ou « Ajouter à l'écran d'accueil »."))
        : liste(etape("Ouvre cette page dans Chrome ou Edge."), etape("Clique sur l'icône d'installation dans la barre d'adresse, ou cherche « Installer » dans le menu du navigateur."))),
      el("p", { className: "doux" }, "Si l'app est déjà installée, ces choix n'apparaissent pas : cherche son icône."),
      deja && el("p", { className: "doux" }, "Tu retrouves tes données si tu installes l'app depuis ce navigateur. Si tu en changes, fais une sauvegarde dans les réglages, puis restaure-la dans l'app installée.")));
  }

  function blocInstaller(accueil) {
    if (!(accueil ? I.aProposer() : I.utile())) return null;
    return el("section", { className: "bloc" }, el("h2", {}, "Installer l'app"),
      el("p", {}, "Elle s'ouvre avec son icône, en plein écran, et marche sans Internet."),
      el("div", { className: "rang-boutons" }, bouton(I.direct() ? "Installer" : "Voir comment faire", () => essayer(installer), "principal"),
        accueil && bouton("Plus tard", () => { I.reporter(); afficher(); annoncer("Tu retrouves l'installation dans les réglages."); })));
  }

  /* ---------- Partie admin ---------- */

  const codeAdmin = () => V.actif(meta.verrou, Date.now());
  const garderVerrou = (verrou) => appliquer([], Object.assign({}, meta, { verrou }));
  const champCode = () => el("input", { type: "password", inputMode: "numeric", autocomplete: "off", maxLength: 8 });

  /* Fait l'action tout de suite, ou après le code s'il y en a un. */
  function enAdmin(action) {
    if (!peutRegler()) return;
    if (!codeAdmin() || ouvert) return action();
    const code = champCode();
    ouvrir("Partie admin", el("div", { className: "pile" }, champ("Code", code), lien("Code oublié ?", demanderRetrait)), async () => {
      const v = codeAdmin();
      if (v) {
        const pause = V.attente(v, Date.now());
        if (pause) throw new Error("Trop d'essais. Réessaie dans " + Math.ceil(pause / 1000) + " secondes.");
        const { juste, verrou } = await V.essayer(v, code.value, Date.now());
        await garderVerrou(verrou);
        code.value = "";
        if (!juste) throw new Error("Ce code n'est pas le bon.");
        if (v.retraitDemandeLe) annoncer("Le retrait du code est annulé.");
      }
      ouvert = true;
      feuille.addEventListener("close", action, { once: true });
    }, { action: "Ouvrir" });
    code.focus();
  }

  function demanderRetrait() {
    const le = V.retraitLe(codeAdmin());
    if (le) return annoncerRetrait();
    ouvrir("Code oublié", el("div", { className: "pile" },
      el("p", {}, "Le code sera retiré dans 24 heures. Aucune donnée n'est effacée, et tout le monde peut continuer à noter."),
      el("p", {}, "En attendant, l'accueil affiche la demande à tout le monde. Entrer le bon code l'annule.")),
    () => garderVerrou(Object.assign({}, codeAdmin(), { retraitDemandeLe: Date.now() })), { action: "Demander le retrait" });
  }
  function annoncerRetrait() {
    feuille.close();
    annoncer("Le retrait est déjà demandé : la date est sur l'accueil.");
  }

  function ouvrirCode() {
    const un = champCode(), deux = champCode();
    ouvrir(codeAdmin() ? "Changer le code" : "Ajouter un code", el("div", { className: "pile" },
      champ("Nouveau code, de 4 à 8 chiffres", un), champ("Le même code, encore une fois", deux),
      el("p", { className: "doux" }, "Ne reprends pas le code de ton téléphone ou de ta banque. Le code vaut pour cet appareil seulement."),
      el("p", { className: "doux" }, "Il évite les erreurs et les regards curieux, mais ce n'est pas une vraie sécurité : les données ne sont pas chiffrées, et quelqu'un qui s'y connaît peut les lire sur l'appareil.")), async () => {
      if (!V.possible()) throw new Error("Cet appareil ne permet pas de protéger un code ici. Installe l'app depuis son adresse web pour l'utiliser.");
      if (!V.formeValable(un.value)) throw new Error("Le code compte de 4 à 8 chiffres.");
      if (un.value !== deux.value) throw new Error("Les deux codes sont différents.");
      const verrou = await V.creer(un.value);
      ouvert = true;
      await garderVerrou(verrou);
      annoncer("Code enregistré. Il sera demandé à la prochaine ouverture.");
    });
  }

  function blocCode() {
    const code = codeAdmin();
    return el("section", { className: "bloc" }, el("h2", {}, "Code de la partie admin"),
      el("p", { className: "doux" }, code ? "Le code est demandé à chaque ouverture de la partie admin." : "Sans code, chacun peut choisir un responsable admin dans la liste. Un code facultatif évite cela."),
      bouton(code ? "Changer le code" : "Ajouter un code", ouvrirCode),
      code && bouton("Retirer le code", () => essayer(async () => { await garderVerrou(null); annoncer("Le code est retiré."); })));
  }

  /* Choix du fond, chacun montré dans ses propres couleurs. */
  /* À quel thème répond chaque son. */
  const SON_VU = { pipi: () => vu("pipi"), caca: () => vu("caca"), couche: () => themeVu("couche"), repas: () => themeVu("repas"), rot: () => vu("rot"), bain: () => themeVu("hygiene"), sommeil: () => themeVu("sommeil"), loisir: () => themeVu("loisir"),
    rires: () => vu("rit") || vu("joyeux"), pleurs: () => vu("pleure") || vu("boude"), soin: () => themeVu("soin") || vu("visite") || themeVu("hygiene"), etape: () => vu("etape"), autre: () => true };
  function blocSons() {
    const garder = (nouveau) => { if (!S.changer(nouveau)) annoncer("L'appareil refuse de garder ce choix : il sera perdu à la fermeture."); suivre(); };
    const mode = choix("Quand tu enregistres", S.MODES, S.lire().mode, () => garder({ mode: mode.lire() }));
    const nuit = coche("Silence pendant la nuit (" + [...new Set((actifs().length ? actifs() : [null]).map((e) => plageLue(R.plagesDe(e).nuit)))].join(" ou ") + ")", S.lire().silenceNuit);
    nuit.noeud.addEventListener("change", () => garder({ silenceNuit: nuit.lire() }));
    const lignes = S.NOMS.filter(([cle]) => SON_VU[cle]()).map(([cle, nom]) => {
      const c = coche(nom, S.lire().types.includes(cle));
      c.noeud.addEventListener("change", () => garder({ types: S.NOMS.map(([k]) => k).filter((k) => k === cle ? c.lire() : S.lire().types.includes(k)) }));
      return { c, noeud: el("div", { className: "son" }, c.noeud, el("span", { className: "son-nom" }, nom), el("button", { type: "button", className: "bouton", "aria-label": "Écouter : " + nom, onclick: () => S.ecouter(cle) }, "Écouter")) };
    });
    const liste = el("div", {}, lignes.map((l) => l.noeud)), suite = el("div", { className: "pile" }, nuit.noeud, liste);
    function suivre() {
      const m = S.lire().mode;
      suite.hidden = m === "rien";
      for (const l of lignes) { l.c.noeud.hidden = m !== "choix"; l.noeud.lastChild.previousSibling.hidden = m === "choix"; }
    }
    suivre();
    return S.possible() && el("section", { className: "bloc" }, el("h2", {}, "Sons"),
      el("p", { className: "doux" }, "Un petit son peut confirmer ce que tu notes. Ce choix ne vaut que pour cet appareil."), mode.noeud, suite);
  }

  /* ---------- Rappels ---------- */

  /* Une même habitude pour plusieurs enfants ne fait qu'un rappel. */
  function regrouper(paires, parHeure) {
    const par = new Map();
    /* Dans l'agenda, des enfants qui n'ont pas les mêmes heures ont chacun leur rappel. */
    for (const [enfant, h] of paires) { const nom = nomHabitude(h), heure = parHeure ? R.plagesDe(enfant)[h.moment][0] : null, cle = nom + " " + heure; if (!par.has(cle)) par.set(cle, { habitude: h, nom, heure, enfants: [] }); par.get(cle).enfants.push(enfant); }
    return [...par.values()];
  }
  let dejaRappeles = null;
  /* Prévient quand une habitude vient d'arriver, app ouverte. Au lancement, l'accueil les montre déjà : rien ne sonne. */
  function verifierRappels() {
    if (!doc || document.hidden || feuille.open || !annonce.hidden || accesFini()) return;
    const maintenant = new Date();
    const dus = actifs().flatMap((e) => R.attentes(siens(e), enfantVu(e), maintenant).map((h) => [e, h])), cle = ([e, h]) => e.id + " " + nomHabitude(h);
    const nouveaux = dejaRappeles ? dus.filter((x) => !dejaRappeles.has(cle(x))) : [];
    dejaRappeles = new Set(dus.map(cle));
    if (!P.actifs() || !nouveaux.length) return;
    annoncer("Rappel : " + regrouper(nouveaux).map((g) => g.nom + " (" + g.enfants.map((e) => e.prenom).join(", ") + ")").join(" ; "));
    clearTimeout(minuterie);
    annonce.append(lien("OK", () => { annonce.hidden = true; }));
    S.rappeler(nuitQuelquePart(maintenant));
  }
  const aHeure = () => regrouper(actifs().flatMap((e) => habitudesDe(e).filter((h) => h.moment && habitudeVue(h)).map((h) => [e, h])), true);
  function ouvrirAgenda() {
    const groupes = aHeure().sort((x, y) => x.heure < y.heure ? -1 : 1);
    const lignes = groupes.map((g) => {
      const nom = g.nom + (groupes.some((x) => x !== g && x.nom === g.nom) ? " (" + g.enfants.map((e) => e.prenom).join(", ") + ")" : "");
      const c = coche(nom, true), quand = el("input", { type: "time", value: g.heure, "aria-label": "Heure : " + nom });
      return { g, c, quand, noeud: el("div", { className: "son" }, c.noeud, quand) };
    });
    const prenoms = coche("Écrire les prénoms", false);
    const jours = choix("Pendant", [["30", "30 jours"], ["90", "90 jours"], ["", "Sans fin"]], "30");
    ouvrir("Rappels dans l'agenda", el("div", { className: "pile" },
      el("p", { className: "doux" }, "L'agenda sonnera chaque jour à ces heures, même si l'app est fermée. Il ne sait pas ce qui est déjà noté."),
      el("div", {}, lignes.map((l) => l.noeud)), jours.noeud, prenoms.noeud,
      el("p", { className: "doux" }, "Un agenda est souvent copié sur Internet, chez Google ou Apple par exemple, et parfois partagé. Choisis de préférence un agenda personnel. Pour changer ou arrêter les rappels, supprime-les dans l'agenda.")), async () => {
      const pris = lignes.filter((l) => l.c.lire());
      if (!pris.length) throw new Error("Choisis au moins un rappel.");
      if (pris.some((l) => !l.quand.value)) throw new Error("Indique une heure pour chaque rappel.");
      const texte = P.agenda(pris.map(({ g, quand }) => ({ cle: [g.habitude.prevoir, g.habitude.apres, g.habitude.moment, groupes.some((x) => x !== g && x.nom === g.nom) && g.heure.replace(":", "")].filter(Boolean).join("-"), heure: quand.value,
        titre: g.nom + (prenoms.lire() ? " : " + g.enfants.map((e) => e.prenom).join(", ") : "") })), Number(jours.lire()) || null, new Date());
      if (await donnerFichier(new File([texte], "rappels-bebes.ics", { type: "text/calendar" }))) annoncer("Ouvre le fichier « rappels-bebes.ics », puis accepte de l'ajouter à ton agenda.");
    });
  }
  function blocRappels() {
    const garder = (oui) => { if (!oui) annoncer("L'appareil refuse de garder ce choix : il sera perdu à la fermeture."); };
    const dans = coche("Me prévenir quand l'app est ouverte", P.actifs()), son = coche("Avec un petit son", S.lire().rappel);
    dans.noeud.addEventListener("change", () => { garder(P.changer(dans.lire())); son.noeud.hidden = !dans.lire() || !S.possible(); if (!dans.lire()) { son.ecrire(false); garder(S.changer({ rappel: false })); } });
    son.noeud.addEventListener("change", () => { garder(S.changer({ rappel: son.lire() })); if (son.lire()) S.ecouter("rappel"); });
    son.noeud.hidden = !P.actifs() || !S.possible();
    return actifs().length > 0 && R.HABITUDES.some(themeVu) && el("section", { className: "bloc" }, el("h2", {}, "Rappels"),
      el("p", { className: "doux" }, "Ils suivent vos habitudes. L'app ne peut pas sonner quand elle est fermée : pour cela, envoie les heures dans l'agenda du téléphone."),
      dans.noeud, son.noeud,
      aHeure().length ? bouton("Ajouter à l'agenda du téléphone", ouvrirAgenda) : el("p", { className: "doux" }, "Pour l'agenda, ajoute d'abord une habitude avec un moment, par exemple « Repas à midi ». Cela se fait dans « Vos habitudes »."));
  }

  /* ---------- Ce qu'on suit ---------- */

  const NOMS_THEMES = { repas: ["Repas", "biberon"], couche: ["Couche", "lange"], sommeil: ["Sommeil", "sommeil"], loisir: ["Loisir", "jeu"], humeur: ["Humeur", "joyeux"], hygiene: ["Hygiène", "bain"], soin: ["Soin", "soin"], grandir: ["Grandir", "etape"] };
  const SOUS_THEMES = { soin: "Autre soin", autre: "Autre loisir", tetee: "Tétée au sein" };
  const parties = (t) => [...R.THEMES[t].principaux, ...(R.THEMES[t].details || [])];
  const garderCaches = (liste) => appliquer([], Object.assign({}, meta, { caches: liste }));
  /* Remettre un thème dont tout était retiré le remet en entier : sinon il resterait vide. */
  function basculerTheme(t) {
    const cle = "theme:" + t, sans = caches().filter((c) => c !== cle);
    if (themeVu(t)) {
      if (Object.keys(NOMS_THEMES).filter(themeVu).length < 2) return annoncer("Garde au moins un thème.");
      return essayer(() => garderCaches([...sans, cle]));
    }
    return essayer(() => garderCaches(R.THEMES[t].principaux.every((c) => sans.includes(c)) ? sans.filter((c) => !parties(t).includes(c)) : sans));
  }
  /* Le même bloc au premier lancement et dans les réglages : un appui ajoute ou retire un thème. */
  function blocThemes(accueil) {
    const retires = Object.keys(NOMS_THEMES).filter(themeVu).flatMap(parties).filter((c) => !vu(c));
    return el("section", { className: "bloc" }, el("h2", {}, accueil ? "Que veux-tu suivre ?" : "Ce que tu suis"),
      el("p", { className: "doux" }, accueil ? "Touche un thème pour le retirer ou le remettre. Tu pourras changer d'avis dans les réglages."
        : "Un thème retiré disparaît de l'app, sans rien effacer. Il revient avec tout ce qui était noté. Ce choix ne vaut que pour cet appareil."),
      el("div", { className: "legende themes" }, Object.entries(NOMS_THEMES).map(([t, [nom, dessin]]) => el("button", { type: "button", className: "puce-logo", id: "theme-" + t, "aria-pressed": String(themeVu(t)),
        onclick: async () => { await basculerTheme(t); const b = document.getElementById("theme-" + t); if (b) b.focus({ preventScroll: true }); } }, logo(dessin, 28), el("span", {}, nom)))),
      !accueil && retires.length > 0 && el("p", { className: "doux" }, "Retirés aussi : " + retires.map((c) => (SOUS_THEMES[c] || LOGOS[c][0]).toLowerCase()).join(", ") + "."),
      bouton("Choisir en détail", ouvrirThemes));
  }
  function ouvrirThemes() {
    const choix = Object.entries(NOMS_THEMES).map(([t, [nom, dessin]]) => {
      const theme = coche(nom, themeVu(t));
      theme.noeud.insertBefore(logo(dessin, 24), theme.noeud.lastChild);
      const p = R.THEMES[t], sous = parties(t).length < 2 ? [] : parties(t).map((c) => ({ cle: c, c: coche(SOUS_THEMES[c] || LOGOS[c][0], !caches().includes(c)) }));
      for (const s of sous) s.c.noeud.insertBefore(logo(s.cle, 20), s.c.noeud.lastChild);
      const aucun = () => sous.length > 0 && sous.filter((s) => p.principaux.includes(s.cle)).every((s) => !s.c.lire());
      const zone = el("div", { className: "sous-themes", role: "group", "aria-label": nom + " : détails" }, sous.map((s) => s.c.noeud));
      const suivre = () => { zone.hidden = !sous.length || !theme.lire(); };
      theme.noeud.addEventListener("change", () => { if (theme.lire() && aucun()) for (const s of sous) s.c.ecrire(true); suivre(); });
      /* Sans rien à noter, le thème se retire de lui-même. */
      zone.addEventListener("change", () => { if (aucun()) { theme.ecrire(false); suivre(); theme.noeud.firstChild.focus(); } });
      suivre();
      return { t, theme, sous, noeud: el("section", { className: "bloc theme" }, theme.noeud, zone) };
    });
    ouvrir("Ce que tu suis", el("div", { className: "pile" }, el("p", { className: "doux" }, "Décoche ce que tu ne veux pas voir. Rien n'est effacé."), choix.map((x) => x.noeud)), async () => {
      if (choix.every((x) => !x.theme.lire())) throw new Error("Garde au moins un thème.");
      await garderCaches(choix.flatMap((x) => [!x.theme.lire() && "theme:" + x.t, ...x.sous.map((s) => !s.c.lire() && s.cle)]).filter(Boolean));
    });
  }

  function blocAmbiance() {
    const garder = (nouveau) => { if (!A.changer(nouveau)) annoncer("L'appareil refuse de garder ce choix : il sera perdu à la fermeture."); };
    const clarte = choix("Clair ou sombre", A.CLARTES, A.lire().clarte, () => { garder({ clarte: clarte.lire() }); montrer(); });
    const apercus = el("div", { className: "fonds" }, A.FONDS.map(([cle, nom]) => {
      return el("button", { type: "button", className: "fond-choix", "data-fond": cle, onclick: () => { garder({ fond: cle }); montrer(); } },
        A.motif(cle, "motif-" + cle, .5), el("span", {}, nom));
    }));
    const montrer = () => {
      for (const b of apercus.children) {
        b.toggleAttribute("data-sombre", A.sombre());
        b.setAttribute("aria-pressed", String(b.getAttribute("data-fond") === A.lire().fond));
      }
    };
    montrer();
    return el("section", { className: "bloc" }, el("h2", {}, "Ambiance"), apercus, clarte.noeud,
      el("p", { className: "doux" }, "Le choix reste sur cet appareil."));
  }

  /* Mise à jour : cherchée à l'ouverture et au retour dans l'app, une fois par heure au plus. Rien ne se recharge sans un appui. */
  let majReportee = false, majCherchee = 0;
  async function chercherMaj() {
    if (!M.possible() || !navigator.onLine || Date.now() - majCherchee < 3600000) return;
    majCherchee = Date.now();
    try { if (await M.chercher() && vue === "accueil" && !feuille.open) afficher(); } catch (e) { majCherchee = 0; }
  }
  /* Le rechargement attend la fin d'une saisie ouverte pendant le téléchargement. */
  let majEnCours = false;
  function boutonMaj() {
    const b = bouton(majEnCours ? "Téléchargement…" : "Mettre à jour", () => essayer(async () => {
      if (majEnCours) return;
      majEnCours = b.disabled = true;
      b.textContent = "Téléchargement…";
      try {
        await M.telecharger();
        while (feuille.open) await new Promise((ok) => feuille.addEventListener("close", ok, { once: true }));
        M.recharger();
      } catch (e) {
        majEnCours = b.disabled = false;
        b.textContent = "Mettre à jour";
        throw e;
      }
    }), "principal");
    b.disabled = majEnCours;
    return b;
  }
  function rappelMaj() {
    return M.nouvelle() && !majReportee && el("section", { className: "bloc maj" }, el("p", {}, "Nouvelle version " + M.nouvelle()),
      el("div", { className: "rang-boutons" }, boutonMaj(), bouton("Plus tard", () => { majReportee = true; afficher(); annoncer("Tu retrouves la mise à jour dans les réglages."); })));
  }
  function blocMaj() {
    const etat = el("div", { className: "pile", role: "status" });
    const montrer = (...n) => etat.replaceChildren(...n.filter(Boolean));
    const chercher = bouton("Chercher une mise à jour", async () => {
      chercher.disabled = true;
      montrer(el("p", { className: "doux" }, "Recherche…"));
      try {
        const v = await M.chercher();
        if (v) proposer(v); else montrer(el("p", {}, "✓ Tu as la dernière version."));
      } catch (e) { montrer(el("p", {}, e.message)); }
      chercher.disabled = false;
    });
    const proposer = (v) => { chercher.hidden = true; montrer(el("p", {}, "La version " + v + " est disponible. Tes données restent sur l'appareil."), boutonMaj()); };
    if (M.nouvelle()) proposer(M.nouvelle());
    return el("section", { className: "bloc" }, el("h2", {}, "Version de l'app"), el("p", {}, "Version installée : " + M.VERSION),
      M.possible() ? [etat, chercher] : el("p", { className: "doux" }, "Ce fichier d'essai ne se met pas à jour tout seul."));
  }

  /* ---------- Aide : ce que veut dire chaque logo ---------- */

  /* Les dessins et les noms viennent de LOGOS, comme partout ailleurs. Un logo ajouté là-bas doit recevoir sa phrase ici. */
  const AIDE = [
    ["Couche", "couche", { pipi: "Il y avait de l'urine dans la couche.", caca: "Il y avait des selles dans la couche.",
      peau: "Le postérieur était rouge ou avait des boutons.", lange: "Une couche changée. Dans l'historique, le chiffre à côté compte toutes les couches du jour.",
      pot: "Un passage sur le petit pot. Il n'apparaît que si tu l'ajoutes dans les réglages de l'enfant, sous « Petit pot et propreté ». Un enfant « propre » n'a plus de couche à noter, et son historique reste." }],
    ["Repas", "repas", { biberon: "Un biberon, au lait maternel ou artificiel. On note la quantité préparée et ce qui reste. L'app en déduit la quantité bue.",
      tetee: "Une tétée au sein. On note le sein gauche, le droit ou les deux, et si on veut la durée et comment ça s'est passé. Si on touche les deux seins, l'ordre est retenu : 1 puis 2.",
      rot: "Le bébé a fait son rot. Le bouton « Noter le rot » n'apparaît que dans le quart d'heure après le repas. Ce logo est caché au départ : pour le voir dans l'historique, touche « Filtre », puis « Tout » ou « Rot ».",
      marque: "Le premier biberon d'une nouvelle marque de lait en poudre, pour retrouver la date du changement." }],
    ["Sommeil", "sommeil", { sommeil: "Une sieste ou une nuit. On note l'heure où le bébé s'endort, puis son réveil." }],
    ["Loisir", "loisir", { jeu: "Un moment de jeu.", decouverte: "Découvrir un objet, un son ou une matière.", promenade: "Une sortie, à pied ou en poussette.", 
      histoire: "Une histoire racontée.", livre: "Un livre regardé ou lu ensemble.", ecran: "Du temps devant un écran : télévision, tablette ou téléphone.", autre: "Une autre activité, dont on écrit le nom." }],
    ["Humeur", "humeur", { joyeux: "Il sourit, il est de bonne humeur.", rit: "Il rit aux éclats.", calme: "Il est éveillé et tranquille.", calin: "Il veut être dans les bras.", fatigue: "Il bâille ou se frotte les yeux.",
      agite: "Il bouge beaucoup, il a du mal à se poser.", boude: "Il fait la moue.", pleure: "Il pleure." }],
    ["Hygiène", "hygiene", { bain: "Le bain, avec sa durée si on veut.", toilette: "Une toilette au gant, sans bain.", cheveux: "Les cheveux lavés ou brossés.", visage: "Le visage lavé.", yeux: "Les yeux nettoyés.", nez: "Le nez nettoyé.",
      oreilles: "Les oreilles nettoyées.", dents: "Les dents ou les gencives brossées.", ongles: "Les ongles coupés.", genitales: "Les parties génitales nettoyées, en dehors du change.", nombril: "Le nombril ou le cordon nettoyé.", creme: "Une crème de tous les jours. Une crème prescrite se note plutôt dans « Soin », comme médicament." }],
    ["Soin", "soin", { temperature: "Une température mesurée. Dans l'historique, c'est la plus haute du jour qui s'affiche.", medicament: "Un médicament donné, avec sa dose. L'app ne vérifie pas la dose.", soin: "Un soin, par exemple un bandage." }],
    ["Visite médicale", "visite", { visite: "Le poids et la taille, et si tu veux la vue, la pointure, les vaccins ou le prochain rendez-vous. Le bouton est dans la fiche de l'enfant. L'app ne montre ni courbe ni avis." }],
    ["Moment important", "etape", { etape: "Une première fois : premier sourire, premier mot, premier coiffeur… Le bouton est dans la fiche de l'enfant. Une première fois notée n'est plus proposée. Aucun âge n'est indiqué, car chaque enfant avance à son rythme." }]
  ];
  /* Le filtre suit l'ordre des boutons. ORDRE, lui, dit quoi montrer d'abord quand la place manque. */
  const ORDRE_FILTRE = [...new Set([...AIDE.flatMap((a) => Object.keys(a[2])), ...Object.keys(LOGOS)])];
  let retourAide = "accueil";
  /* Quitter les réglages referme la partie admin, comme avec les autres pages. */
  const ouvrirAide = () => { retourAide = vue; vue = "aide"; ouvert = false; afficher(); scrollTo(0, 0); };

  function ecranAide() {
    const explique = (dessin, nom, phrase) => el("div", { className: "explique" }, el("span", { className: "dessin", "aria-hidden": "true" }, dessin), el("p", {}, nom && el("strong", {}, nom), el("span", {}, phrase)));
    const rond = (choisi) => el("span", { className: choisi ? "choisi" : "" }, el("span", { className: "rond" }, choisi ? "✓" : ""));
    return [entete("Aide", lien("Retour", () => { vue = retourAide; afficher(); scrollTo(0, 0); })),
      el("div", { className: "pile" },
        el("p", {}, "Voici ce que veut dire chaque logo. Les couleurs et les dessins sont les mêmes partout dans l'app."),
        AIDE.map(([mot, genre, phrases]) => [mot, genre, phrases, Object.keys(phrases).filter(vu)]).filter((x) => x[3].length).map(([mot, genre, phrases, cles]) => el("section", { className: "bloc" },
          el("h2", {}, "Bouton « " + mot + " »"),
          logosGenre(genre).length + cles.length > 2 && el("p", { className: "doux sur-bouton" }, "Sur le bouton : ", logosGenre(genre).map((c) => logo(c, 20))),
          cles.map((c) => explique(logo(c, 30), LOGOS[c][0], phrases[c])))),
        el("section", { className: "bloc" }, el("h2", {}, "Les signes de l'accueil"),
          explique(rond(true), "Enfant choisi", "Les boutons du bas notent pour lui. Touche sa carte pour l'écarter."),
          explique(rond(false), "Enfant écarté", "Sa carte est estompée. Les boutons du bas ne notent rien pour lui."),
          themeVu("sommeil") && explique(el("span", { className: "dodo" }, logo("sommeil", 11)), "Barre violette", "Le bébé a dormi pendant ce temps. Plus la barre est longue, plus il a dormi."),
          themeVu("humeur") && explique(el("span", { className: "humeur h-joyeux" }, logo("joyeux", 14)), "Barre avec un visage", "Une humeur, du début à la fin. Si la fin n'est pas notée après trois heures, seul le visage reste, sans durée."),
          explique(el("strong", {}, "18h"), "Les dernières heures", "Le temps descend : le plus ancien est en haut, maintenant est en bas."),
          explique(el("span", { className: "marque" }, logo("pipi", 22), el("sup", {}, "2")), "Petit chiffre", "La même chose a été notée plusieurs fois à peu près au même moment, ici deux fois."),
          explique(el("strong", {}, "+2"), "Plus un nombre", "La place manque : il y a encore deux logos à cet endroit. « Voir la fiche » montre tout."),
          themeVu("soin") && explique([logo("soin", 20), el("strong", {}, "0/1")], "Soins prévus", "Le nombre de soins notés aujourd'hui, sur ceux qui sont prévus. Touche le bouton pour les noter. Tu choisis ce qui est prévu dans les réglages de l'enfant."),
          explique(el("strong", {}, "…"), "Appui long", "Garde le doigt une demi-seconde sur la carte d'un enfant choisi : sa fiche s'ouvre, comme avec « Voir la fiche »."),
          explique(logo("biberon", 24), "Bouton d'habitude", "Ce qui vient d'habitude ensuite, par exemple « Repas après dodo » ou « Dodo l'après-midi ». Touche-le pour le noter. C'est un rappel choisi dans les réglages, pas un conseil.")),
        el("section", { className: "bloc" }, el("h2", {}, "Choisir ce que tu suis"),
          el("p", {}, "Dans les réglages, « Ce que tu suis » retire un thème entier, comme Loisir, ou une partie d'un thème, comme le rot ou les ongles. Les boutons, les logos et les pages qui en parlent disparaissent."),
          el("p", {}, "Ce qui est déjà noté n'est pas effacé : tout revient si tu remets le thème. Les sauvegardes contiennent toujours tout. Ce choix ne vaut que pour cet appareil.")),
        el("section", { className: "bloc" }, el("h2", {}, "Plusieurs téléphones"),
          el("p", {}, "Dans les réglages, « Échanger avec un autre téléphone » met en commun ce qui est noté sur deux téléphones. L'un montre un code, l'autre le scanne, puis on inverse. Il faut le refaire de temps en temps, par exemple quand on se relaie."),
          el("p", {}, "Pour un nouveau téléphone, touche « Inviter un membre ». Tu choisis la personne et ses droits, puis elle scanne le code."),
          Object.values(PROFILS).map(([nom, phrase]) => el("p", {}, el("strong", {}, nom + ". "), phrase)),
          el("p", {}, "À la fin d'une garde, la personne montre son code à un parent, puis scanne le sien. Le parent reçoit ses saisies. Il redonne des heures, ou finit la garde : les données de la famille s'effacent alors du téléphone de la personne."),
          el("p", {}, SANS_RESEAU),
          el("p", {}, "Tout s'additionne. Si la même saisie a été changée des deux côtés, le changement le plus récent est gardé et l'autre reste visible. Une saisie supprimée ne revient pas. Si deux personnes ont noté le même biberon, l'app te le demande.")),
        el("section", { className: "bloc" }, el("h2", {}, "Organiser une journée"),
          el("p", {}, "Dans les réglages, « Vos habitudes » relie une chose à un moment : matin, midi, après-midi, soirée ou nuit. Tu peux changer les heures de chaque moment, pour tous les enfants ou pour un seul."),
          el("p", {}, "Une habitude vaut au départ pour tous les enfants et toute la famille : elle passe aux autres téléphones avec l'échange. Tu peux la limiter à un enfant, ou la garder seulement sur ton téléphone."),
          el("p", {}, "La fiche de l'enfant montre alors « Sa journée » : ce qui est prévu à chaque moment, et ce qui est déjà noté. Touche une chose pour la noter."),
          el("p", {}, "Dans les réglages, « Rappels » peut te prévenir quand l'app est ouverte, ou envoyer ces heures dans l'agenda du téléphone, qui sonnera même si l'app est fermée.")),
        el("section", { className: "bloc" }, el("h2", {}, "Les sons"),
          el("p", {}, "Au départ, l'app est muette. Dans les réglages, « Sons » permet de tout activer, ou de choisir : pipi, caca, pleurs et d'autres. Le son se joue quand tu enregistres, jamais pendant la nuit si tu laisses le silence activé.")),
        el("section", { className: "bloc" }, el("h2", {}, "Le rond de chaque enfant"),
          [["nourrisson", "Nourrisson", "Jusqu'à 1 an."], ["bambin", "Bambin", "De 1 à 3 ans."], ["petit", "Petit enfant", "À partir de 3 ans."]].map(([a, nom, quand]) =>
            explique(el("span", { className: "badge c-bleu" }, svg("svg", { viewBox: "0 0 40 40", class: "silhouette" }, ...SILHOUETTES[a].map(([t, x]) => svg(t, x)))), nom, quand)),
          el("p", { className: "doux" }, "Le dessin suit la date de naissance. Sans date, on voit l'initiale. Une photo peut le remplacer : ouvre la fiche de l'enfant, puis « Réglages ».")),
        el("section", { className: "bloc" }, el("h2", {}, "Dans l'historique"),
          explique([logo("biberon", 20), el("strong", {}, "90")], "Nombre à côté d'un logo", "Pour le biberon, les ml bus. Pour le sommeil, les heures. Pour la température, les degrés. Pour le reste, le nombre de fois."),
          explique(el("strong", {}, "Filtre"), "Choisir ce qu'on voit", "Touche ce bouton pour ne voir qu'un ou plusieurs types, par exemple le biberon et le caca. La vue Mois en montre un seul à la fois."),
          explique(el("span", { className: "trait-maintenant" }), "Ligne horizontale", "Dans la vue Jour, c'est l'heure qu'il est.")),
        el("section", { className: "bloc" }, el("h2", {}, "À propos de l'app"),
          el("p", {}, "BabyTracker Multi aide à noter les repas, les couches, le sommeil et les soins de plusieurs bébés."),
          el("p", {}, "Tout ce que tu notes reste sur cet appareil. Rien n'est envoyé sur Internet. Si l'appareil est perdu, on retrouve tout avec une sauvegarde, ou avec un autre téléphone qui a fait un échange."),
          el("p", {}, "L'app ne donne pas d'avis médical. En cas de doute sur la santé d'un bébé, demande à un professionnel de santé. « Non noté » ne veut pas dire « non fait ».")))];
  }

  function ecranReglages() {
    const qui = choix("Qui utilise cet appareil ?", responsables().map((p) => [p.id, nomComplet(p)]), responsable().id,
      () => essayer(() => { ouvert = false; return appliquer([], Object.assign({}, meta, { personneId: qui.lire() })); }));
    const acces = peutRegler(), ferme = acces && codeAdmin() && !ouvert;
    return [entete("Réglages", lien("Retour", aller("accueil"))),
      el("div", { className: "pile" },
        bouton("Aide : que veut dire chaque logo ?", ouvrirAide),
        familles.length > 1 && el("section", { className: "bloc" }, el("h2", {}, "Familles suivies"), choixFamille(),
          el("p", { className: "doux" }, "Chaque famille est séparée : ses réglages, ses rappels et ses échanges ne concernent qu'elle. Les rappels ne marchent que pour la famille affichée.")),
        blocInstaller(false),
        meta.membre ? el("section", { className: "bloc" }, el("h2", {}, "Ce téléphone"), el("p", {}, "Utilisé par " + nomComplet(responsable(), droitsLus(responsable())) + ".")) :
        responsables().length > 1 && el("section", { className: "bloc" }, qui.noeud),
        blocEchange(),
        blocThemes(false),
        blocAmbiance(),
        blocSons(),
        blocRappels(),
        blocMaj(),
        (!acces || ferme) && el("section", { className: "bloc" }, el("h2", {}, "Partie admin"),
          el("p", { className: "doux" }, "Enfants, responsables, soins prévus et sauvegardes." + (acces ? "" : " " + responsable().nom + " n'y a pas accès, mais peut " + (droitsDe(responsable()).noter ? "noter et " : "") + "consulter l'historique.")),
          ferme && bouton("Entrer le code", () => enAdmin(afficher), "principal")),
        !acces && blocHabitudes(),
        ...(acces && !ferme ? blocsAdmin() : []))];
  }

  const blocEchange = () => el("section", { className: "bloc" }, el("h2", {}, "Autres téléphones"),
    el("p", { className: "doux" }, "Mets en commun ce qui est noté sur deux téléphones, avec un code à scanner. Aucun compte, aucune connexion Internet."),
    bouton("Échanger avec un autre téléphone", () => ouvrirEchange(), "principal"),
    peutRegler() ? [bouton("Inviter un membre", () => enAdmin(() => ouvrirEchange(inviter))), el("p", { className: "doux" }, "Pour un nouveau téléphone : tu choisis la personne et ses droits, puis elle scanne ton code.")]
      : el("p", { className: "doux" }, "Pour inviter une nouvelle personne, demande à un admin ou à un responsable permanent."),
    el("h3", {}, "À distance"), el("p", { className: "doux" }, "Un petit fichier chiffré, à envoyer par messagerie ou par mail. Chacun envoie le sien."),
    bouton("Envoyer mes nouveautés", () => ouvrirEchange(envoyerNouveautes)), bouton("Ouvrir un fichier reçu", ouvrirRecu));

  /* L'accès est fini : l'app ne montre plus les saisies. Celles qui restent à rendre passent encore par un échange. */
  const texteDus = (n) => n > 1 ? n + " saisies faites ici n'ont pas encore été rendues à la famille." : "Une saisie faite ici n'a pas encore été rendue à la famille.";
  function ecranFini() {
    const moi = responsable(), d = droitsDe(moi), autres = responsables().filter((p) => p.id !== moi.id && !droitsDe(p).fini), dus = E.aRendre(doc, meta).length;
    const qui = !meta.membre && autres.length > 0 && choix("Quelqu'un d'autre utilise cet appareil ?", autres.map((p) => [p.id, nomComplet(p)]), null, () => essayer(() => appliquer([], Object.assign({}, meta, { personneId: qui.lire() }))));
    return [entete(d.retire ? "Accès retiré" : "Garde terminée"), el("div", { className: "pile" }, choixFamille(),
      el("p", {}, d.retire ? moi.nom + " n'a plus accès à ce suivi." : "La garde de " + moi.nom + " s'est terminée le " + new Date(d.jusqua).toLocaleString("fr-BE", { dateStyle: "long", timeStyle: "short" }) + "."),
      dus > 0 && el("p", {}, el("strong", {}, texteDus(dus))),
      el("p", {}, "Montre ton code à un parent, puis scanne le sien. " + (d.retire ? "" : "Il reçoit tes saisies, et peut te redonner des heures.")),
      bouton("Montrer mon code", () => ouvrirEchange(montrerCode), "principal"), bouton("Scanner le code d'un parent", () => ouvrirEchange(scannerCode)),
      el("p", {}, "À distance : envoie un fichier au parent, puis ouvre le sien."),
      bouton("Envoyer mes nouveautés", () => ouvrirEchange(envoyerNouveautes)), bouton("Ouvrir un fichier reçu", ouvrirRecu),
      qui && el("section", { className: "bloc" }, qui.noeud),
      meta.membre && bouton("Effacer les données de cette famille", quitter, "danger"))];
  }
  function quitter() {
    const dus = E.aRendre(doc, meta).length;
    if (!confirm((dus ? "ATTENTION : " + texteDus(dus) + " Elles seront PERDUES. Montre d'abord ton code à un parent.\n\n" : "") + "Effacer définitivement de ce téléphone toutes les données de cette famille ? Elles restent sur les autres téléphones.")) return;
    return essayer(async () => { await toutVider(); annoncer("Les données de la famille sont effacées de ce téléphone."); });
  }
  async function toutVider() {
    /* D'autres familles sont suivies ici : celle-ci disparaît, les autres ne changent pas. */
    if (familles.length > 1) {
      const partie = base;
      await stockage.remplacer(null);
      familles = familles.filter((f) => f.base !== partie);
      await montrerFamille(familles[0].base);
      await B.supprimerBase(partie);
      return;
    }
    const neuf = R.documentVide(new Date());
    await garderTout(neuf.doc, neuf.meta);
    vue = "accueil"; ecartes.clear();
    afficher();
  }

  /* ---------- Plusieurs familles sur le même téléphone ---------- */

  const nomFamille = (d, m) => { const l = d.enfants.filter((e) => e.statut === "actif").map((e) => e.prenom); return (l.length ? new Intl.ListFormat("fr").format(l) : "Famille sans enfant") + (R.droits(d, m.personneId, new Date()).fini ? " (terminé)" : ""); };
  const familleIci = (f) => f.base === base ? { base, doc, meta } : f;
  async function chargerFamilles() {
    const { bases, courante } = await B.lireFamilles();
    familles = [];
    for (const b of bases) { const lu = await B.stockageLocal(b).charger(); if (lu) familles.push({ base: b, doc: R.migrer(lu.doc), meta: lu.meta }); }
    const f = familles.find((x) => x.base === courante) || familles[0];
    if (f) { base = f.base; stockage = B.stockageLocal(base); }
  }
  /* Tout ce qui était à l'écran concernait l'autre famille : on repart de l'accueil, sans rien garder. */
  async function montrerFamille(b) {
    familles = familles.map(familleIci);
    base = b; stockage = B.stockageLocal(b);
    await recharger();
    familles = familles.map(familleIci);
    annonce.hidden = true; clearTimeout(minuterie);
    vue = "accueil"; fiche = null; ouvert = ficheEntiere = false; ecartes.clear(); horsVue = new Set(); dejaRappeles = null;
    await B.ecrireFamilles(familles.map((f) => f.base), base);
    afficher();
  }
  async function ajouterFamille() {
    const b = B.BASE + "-" + R.nouvelId("fam"), neuf = R.documentVide(new Date()), s = B.stockageLocal(b), m = Object.assign({}, neuf.meta, { caches: caches() });
    await s.remplacer(neuf.doc, m);
    familles = [...familles.map(familleIci), { base: b, doc: neuf.doc, meta: m }];
    await montrerFamille(b);
  }
  const choixFamille = () => familles.length > 1 && el("div", { className: "puces familles", role: "group", "aria-label": "Famille affichée" }, familles.map(familleIci).map((f) =>
    el("button", { type: "button", className: "bouton", "aria-pressed": String(f.base === base), onclick: () => f.base !== base && essayer(() => montrerFamille(f.base)) }, nomFamille(f.doc, f.meta))));

  /* Une habitude de la famille est dans la fiche de chaque enfant : elle passe aux autres téléphones avec l'échange.
     Une habitude gardée ici est dans « meta », avec les enfants concernés : elle ne part ni dans un échange ni dans une sauvegarde. */
  const familialesDe = (enfant) => enfant.habitudes || [];
  const habitudesIci = () => Array.isArray(meta.habitudes) ? meta.habitudes : [];
  const contient = (liste, h) => liste.some((x) => R.memeHabitude(x, h));
  const habitudesDe = (enfant) => { const f = familialesDe(enfant); return [...f, ...habitudesIci().filter((h) => h.enfants.includes(enfant.id) && !contient(f, h)).map(({ apres, prevoir, moment }) => ({ apres, prevoir, moment }))]; };
  /* « avant » et « apres » : { h, ici, enfants }. Seules les fiches qui changent sont modifiées, pour ne pas gêner un échange. */
  function changerHabitude(avant, apres) {
    const objets = actifs().flatMap((e) => {
      const f = familialesDe(e), neuf = f.filter((h) => !(avant && !avant.ici && R.memeHabitude(h, avant.h)));
      if (apres && !apres.ici && apres.enfants.includes(e.id) && !contient(neuf, apres.h)) neuf.push(apres.h);
      return neuf.length === f.length && neuf.every((h) => contient(f, h)) ? [] : [{ collection: "enfants", objet: reviser(doc.enfants.find((x) => x.id === e.id), { habitudes: neuf }) }];
    });
    let ici = habitudesIci().filter((h) => !(avant && avant.ici && R.memeHabitude(h, avant.h)));
    if (apres && apres.ici) {
      const deja = ici.find((h) => R.memeHabitude(h, apres.h));
      ici = [...ici.filter((h) => h !== deja), Object.assign({}, apres.h, { enfants: [...new Set([...(deja ? deja.enfants : []), ...apres.enfants])] })];
    }
    return appliquer(objets, JSON.stringify(ici) === JSON.stringify(habitudesIci()) ? undefined : Object.assign({}, meta, { habitudes: ici }));
  }
  /* Les enfants qui ont les mêmes heures, ensemble. */
  const memesHeures = () => { const par = new Map(); for (const e of actifs()) { const c = JSON.stringify(R.plagesDe(e)); par.set(c, [...(par.get(c) || []), e]); } return [...par.values()]; };
  const nuitQuelquePart = (maintenant) => actifs().some((e) => R.estLaNuit(e, maintenant));
  const pourLesquels = (liste) => liste.length === actifs().length ? liste.length > 1 ? "tous les enfants" : liste[0].prenom : liste.map((e) => e.prenom).join(", ");
  const choixEnfants = (coches) => { const qui = actifs().map((e) => ({ id: e.id, c: coche(e.prenom, coches(e)) }));
    return { noeud: el("div", { role: "group", "aria-label": "Pour quels enfants ?", hidden: qui.length < 2 }, el("span", { className: "doux" }, "Pour quels enfants ?"), qui.map((q) => q.c.noeud)), lire: () => qui.filter((q) => q.c.lire()).map((q) => q.id) }; };
  /* « avant » : { h, ici, enfants }, ou rien pour une nouvelle habitude. Sans accès aux réglages, on ne crée que des habitudes à soi. */
  function ouvrirHabitude(avant) {
    const h = avant && avant.h;
    const mots = R.HABITUDES.filter(themeVu).map((g) => [g, PREVOIR[g]]);
    const prevoir = choix("Prévoir", mots, h ? h.prevoir : mots[0][0]);
    const moment = choix("À quel moment", [["", "N'importe quand"], ...R.MOMENTS.map((m) => [m, MOMENTS[m][0]])], h ? h.moment || "" : "");
    const apres = choix("Après", [["", "Rien de précis"], ...mots], h ? h.apres || "" : themeVu("sommeil") && mots[0][0] !== "sommeil" ? "sommeil" : "");
    const qui = choixEnfants((e) => !avant || avant.enfants.includes(e.id));
    const portee = choix("Sur quels téléphones ?", [["", "Toute la famille"], ["ici", "Seulement celui-ci"]], !peutRegler() || avant && avant.ici ? "ici" : "");
    const noteIci = el("p", { className: "doux" });
    const suivre = () => { noteIci.textContent = portee.lire() ? "Elle reste sur ce téléphone. Les autres ne la reçoivent pas, et une sauvegarde ne la contient pas." : "Les autres téléphones la reçoivent au prochain échange."; };
    portee.noeud.addEventListener("change", suivre); portee.noeud.hidden = !peutRegler(); suivre();
    ouvrir(h ? "Modifier l'habitude" : "Ajouter une habitude", el("div", { className: "pile" }, prevoir.noeud, moment.noeud, apres.noeud, qui.noeud, portee.noeud, noteIci), async () => {
      const n = { apres: apres.lire() || null, prevoir: prevoir.lire(), moment: moment.lire() || null }, enfants = actifs().length < 2 ? actifs().map((e) => e.id) : qui.lire();
      if (!n.apres && !n.moment) throw new Error("Choisis un moment, ou après quoi.");
      if (!R.habitudeValide(n)) throw new Error("Choisis deux choses différentes.");
      if (!enfants.length) throw new Error("Choisis au moins un enfant.");
      const ici = portee.lire() === "ici", remplacee = avant && !avant.ici && R.memeHabitude(avant.h, n);
      if (ici && !remplacee && actifs().filter((e) => enfants.includes(e.id)).every((e) => contient(familialesDe(e), n))) throw new Error("Cette habitude existe déjà pour toute la famille.");
      await changerHabitude(avant, { h: n, ici, enfants });
    }, { supprimer: h && (() => changerHabitude(avant, null)) });
  }
  function ouvrirMoments(enfants) {
    const plages = R.plagesDe(enfants[0]), qui = choixEnfants((e) => enfants.includes(e));
    const lignes = R.MOMENTS.map((m) => { const [de, a] = plages[m].map((v) => el("input", { type: "time", value: v })); return { m, de, a, noeud: el("div", { role: "group", "aria-label": MOMENTS[m][0] }, el("strong", {}, MOMENTS[m][0]), el("div", { className: "deux heures-moment" }, champ("Début", de), champ("Fin", a))) }; });
    ouvrir("Les moments de la journée", el("div", { className: "pile" }, el("p", { className: "doux" }, "Une plage peut passer minuit, comme la nuit. Pour donner ses propres heures à un enfant, ne coche que lui."), qui.noeud, lignes.map((l) => l.noeud)), async () => {
      const n = {};
      for (const l of lignes) {
        n[l.m] = [l.de.value, l.a.value];
        if (!R.plageValide(n[l.m])) throw new Error(MOMENTS[l.m][0] + " : indique un début et une fin différents.");
      }
      const choisis = actifs().length < 2 ? actifs() : actifs().filter((e) => qui.lire().includes(e.id));
      if (!choisis.length) throw new Error("Choisis au moins un enfant.");
      await appliquer(choisis.map((e) => ({ collection: "enfants", objet: reviser(doc.enfants.find((x) => x.id === e.id), { plages: n }) })));
    });
  }
  function blocHabitudes() {
    const regler = peutRegler(), tous = actifs().map((e) => e.id), liste = [];
    for (const e of actifs()) for (const h of familialesDe(e)) {
      const deja = liste.find((x) => R.memeHabitude(x.h, h));
      if (deja) deja.enfants.push(e.id); else if (habitudeVue(h)) liste.push({ h, ici: false, enfants: [e.id] });
    }
    for (const { enfants, ...h } of habitudesIci()) { const la = enfants.filter((id) => tous.includes(id)); if (la.length && habitudeVue(h)) liste.push({ h, ici: true, enfants: la }); }
    const nom = (x) => nomHabitude(x.h) + " (" + pourLesquels(actifs().filter((e) => x.enfants.includes(e.id))) + (x.ici ? ", seulement sur ce téléphone" : "") + ")";
    const proposees = !regler ? [] : [{ apres: "sommeil", prevoir: "repas" }, { apres: "loisir", prevoir: "sommeil" }].filter((p) => habitudeVue(p) && !liste.some((x) => R.memeHabitude(x.h, p)));
    return actifs().length > 0 && R.HABITUDES.some(themeVu) && el("section", { className: "bloc" }, el("h2", {}, "Vos habitudes"),
      el("p", { className: "doux" }, "L'accueil peut rappeler ce que vous prévoyez d'ordinaire. Un bouton apparaît alors sur sa carte, pour noter d'un geste. Il s'efface dès que c'est noté, ou après 3 heures. Avec un moment, il reste affiché pendant ce moment, et la fiche de l'enfant montre sa journée. C'est votre rythme, pas un conseil de l'app. « Jeu » compte tous les loisirs."),
      el("p", { className: "doux" }, regler ? "Une habitude vaut pour tous les enfants et toute la famille, sauf si tu la limites." : "Les habitudes de la famille se changent avec un responsable qui a accès aux réglages. Celles que tu ajoutes restent sur ce téléphone."),
      liste.map((x) => regler || x.ici ? el("button", { type: "button", className: "lien", onclick: () => ouvrirHabitude(x) }, nom(x)) : el("p", {}, nom(x))),
      proposees.map((p) => bouton("Activer : " + nomHabitude(p).toLowerCase(), () => essayer(() => changerHabitude(null, { h: p, ici: false, enfants: tous })))),
      bouton("Ajouter une habitude", () => ouvrirHabitude()),
      el("h3", {}, "Les moments de la journée"),
      memesHeures().flatMap((g) => [el("p", { className: "doux" }, memesHeures().length > 1 && el("strong", {}, g.map((e) => e.prenom).join(", ") + ". "), R.MOMENTS.map((m) => MOMENTS[m][0] + " : " + plageLue(R.plagesDe(g[0])[m])).join(". ") + "."),
        regler && el("button", { type: "button", className: "bouton", "aria-label": "Changer les heures" + (memesHeures().length > 1 ? " : " + g.map((e) => e.prenom).join(", ") : ""), onclick: () => ouvrirMoments(g) }, "Changer les heures")]));
  }

  function blocsAdmin() {
    return [
        el("section", { className: "bloc" }, el("h2", {}, "Enfants"),
          doc.enfants.map((e) => el("button", { type: "button", className: "lien qui", onclick: () => ouvrirEnfant(e) }, badge(e), el("span", {}, e.prenom + (e.statut === "archive" ? " (archivé)" : "")))),
          bouton("Ajouter un enfant", () => ouvrirEnfant())),
        estAdmin() && el("section", { className: "bloc" }, el("h2", {}, "Responsables"),
          responsables().map((p) => el("button", { type: "button", className: "lien", onclick: () => ouvrirResponsable(p) }, nomComplet(p, droitsLus(p), p.allaite && "allaite"))),
          el("p", { className: "doux" }, "Touche un nom pour le changer, dire qui est cette personne, changer ses droits ou indiquer si elle allaite. Le réglage « Allaité ? » de chaque enfant passe avant."),
          bouton("Ajouter un responsable", ajouterResponsable)),
        estAdmin() && blocCode(),
        (vu("soin") || vu("medicament")) && el("section", { className: "bloc" }, el("h2", {}, "Soins et médicaments"),
          el("p", { className: "doux" }, "Ta liste sert de raccourci pendant la saisie. Elle n'indique aucune dose."),
          doc.soins.filter((m) => !m.suivi.supprimeLe && vu(m.genre)).sort((a, b) => a.nom.localeCompare(b.nom, "fr")).map((m) =>
            el("button", { type: "button", className: "lien", onclick: () => ouvrirSoin(m) }, logo(m.genre, 18), " " + m.nom + (m.enfantId === null ? " (pour tous)" : " (pour " + enfantDe(m.enfantId).prenom + ")"))),
          bouton("Ajouter un soin ou un médicament", () => ouvrirSoin())),
        blocHabitudes(),
        el("section", { className: "bloc" }, el("h2", {}, "Sauvegarde"),
          el("p", { className: "doux" }, meta.derniereSauvegarde ? "Dernière sauvegarde : " + new Date(meta.derniereSauvegarde).toLocaleString("fr-BE", { dateStyle: "long", timeStyle: "short" }) : "Aucune sauvegarde pour l'instant."),
          el("p", { className: "doux" }, "Le fichier contient des données de santé et n'est pas chiffré : range-le dans un endroit privé."),
          bouton("Faire une sauvegarde", exporter, "principal"), bouton("Restaurer une sauvegarde", importer)),
        el("section", { className: "bloc" }, el("h2", {}, "Tes données"),
          el("p", { className: "doux" }, "Tout reste sur cet appareil. L'app n'envoie rien sur Internet."),
          bouton("Effacer toutes les données", toutEffacer, "danger"))];
  }

  function ecranBienvenue() {
    const libre = peutRegler() && !codeAdmin();
    return [entete("Bienvenue"), el("div", { className: "pile" }, choixFamille(),
      el("p", {}, "Suis les repas, les couches, le sommeil et bien d'autres choses pour plusieurs bébés à la fois. Tout reste sur cet appareil."),
      !doc.enfants.length && blocThemes(true),
      libre && bouton("Ajouter un enfant", () => ouvrirEnfant(), "principal"),
      libre && !doc.enfants.length && bouton("Rejoindre une famille : scanner l'invitation", () => ouvrirEchange(scannerCode)),
      libre && bouton("Restaurer une sauvegarde", importer),
      I.appareil === "iphone" && I.ouverteEnApp() && el("p", {}, "Tu avais déjà noté des enfants dans Safari ? Ils n'ont pas disparu, mais l'app installée ne les voit pas. Dans Safari, ouvre Réglages et touche « Faire une sauvegarde ». Reviens ensuite ici pour la restaurer."),
      blocInstaller(true),
      lien("Aide : que veut dire chaque logo ?", ouvrirAide),
      (doc.enfants.length > 0 || !libre) && lien("Réglages et enfants archivés", aller("reglages")))];
  }

  /* ---------- Sauvegarde ---------- */

  async function noterSauvegarde() {
    await appliquer([], Object.assign({}, meta, { derniereSauvegarde: R.versIso(new Date()) }));
    annoncer("Sauvegarde créée.");
  }

  /* Remet un fichier à la personne. Renvoie faux si elle a annulé. */
  async function donnerFichier(fichier) {
    /* Sur téléphone, la feuille de partage permet de choisir où ranger le fichier. */
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [fichier] })) {
      try {
        await navigator.share({ files: [fichier] });
        return true;
      } catch (e) { if (e.name === "AbortError") return false; }
    }
    const url = URL.createObjectURL(fichier);
    const a = el("a", { href: url, download: fichier.name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }
  function exporter() {
    return essayer(async () => {
      const nom = "babytracker-" + pourChamp(new Date()).replace(/[T:]/g, "-") + ".json";
      const fichier = new File([JSON.stringify(doc, null, 2)], nom, { type: "application/json" });
      if (await donnerFichier(fichier)) await noterSauvegarde();
    });
  }

  const texteBilan = (b) => b.ajoutes + " ajout(s), " + b.misAJour + " mise(s) à jour." + (b.conflits ? " " + b.conflits + " différence(s) : la version de cet appareil est gardée." : "");

  /* La sauvegarde contient un enfant supprimé depuis : il ne revient que si on le demande. */
  function ouvrirRetour(recu) {
    const choixRetour = R.supprimesDans(doc, recu).map(({ enfant, le }) => ({ id: enfant.id, c: coche("Faire revenir " + enfant.prenom + " (suppression du " + jourCourt(le) + ")", false) }));
    ouvrir("Restaurer la sauvegarde", el("div", { className: "pile" },
      el("p", {}, "Cette sauvegarde contient encore un ou plusieurs enfants que tu as supprimés. Sans rien cocher, le reste est restauré sans eux."),
      choixRetour.map((x) => x.c.noeud)), async () => {
      const r = R.fusionnerSans(doc, recu, choixRetour.filter((x) => x.c.lire()).map((x) => x.id), meta, new Date());
      await stockage.remplacer(r.doc, meta);
      doc = r.doc;
      afficher();
      annoncer(texteBilan(r.bilan));
    }, { action: "Restaurer" });
  }

  function importer() {
    choisirFichier(".json,application/json,.txt,text/plain", async (lu) => {
      if (E.estScelle(lu)) return ouvrirNouveautes(lu);
      const recu = R.migrer(lu);
      const erreur = R.erreurDocument(recu);
      if (erreur) throw new Error(erreur + " Rien n'a été modifié.");

      if (R.memeFamille(doc, recu) && R.supprimesDans(doc, recu).length) return ouvrirRetour(recu);
      if (R.memeFamille(doc, recu)) return reunirFichier(recu);
      if (!doc.enfants.length) return remplacerTout(recu);
      ouvrirEchange();
      etapeEchange("Cette sauvegarde vient d'un autre suivi", el("div", { className: "pile" },
        el("p", {}, "« Réunir » garde tout ce qui est noté ici et y ajoute la sauvegarde."),
        el("p", {}, "« Remplacer » EFFACE définitivement tout ce qui est noté ici, puis met la sauvegarde à la place."),
        el("p", {}, "Aucun des deux ne se défait : en cas de doute, fais d'abord une sauvegarde de ce téléphone.")),
        ["Remplacer", async () => { if (confirm("Effacer définitivement toutes les données présentes ici et les REMPLACER par la sauvegarde ?")) { await remplacerTout(recu); feuille.close(); } }, "danger"],
        ["Réunir", () => reunirFichier(recu), "principal"]);
    });
  }
  /* Un fichier suit le même chemin qu'un échange par codes, avec les mêmes questions. */
  async function reunirFichier(recu) {
    const r = R.fusionner(doc, recu), erreur = R.erreurDocument(r.doc);
    if (erreur) throw new Error(erreur + " Rien n'a été modifié.");
    if (!echange) ouvrirEchange();
    await integrer(r, { distincts: [], resume: null }, null);
  }
  async function remplacerTout(recu) {
      const appareil = { id: R.nouvelId("app"), nom: "Cet appareil" };
      recu.appareils.push(appareil);
      const m = { personneId: (R.admins(recu)[0] || recu.personnes[0]).id, appareilId: appareil.id, derniereSauvegarde: R.versIso(new Date()), verrou: codeAdmin(), caches: caches() };
      await stockage.remplacer(recu, m);
      doc = recu; meta = m; vue = "accueil"; ecartes.clear();
      afficher();
      annoncer("Sauvegarde restaurée.");
  }

  function toutEffacer() {
    if (!confirm(familles.length > 1 ? "Effacer définitivement de cet appareil la famille affichée (" + nomFamille(doc, meta) + ") et toutes ses saisies ? Les autres familles ne changent pas. Cette action ne peut pas être annulée." : "Effacer définitivement tous les enfants et toutes les saisies de cet appareil ? Cette action ne peut pas être annulée.")) return;
    return essayer(async () => {
      if (familles.length > 1) { await toutVider(); return annoncer("Cette famille est effacée de l'appareil."); }
      const neuf = R.documentVide(new Date());
      await stockage.remplacer(neuf.doc, neuf.meta);
      doc = neuf.doc; meta = neuf.meta; vue = "accueil"; ecartes.clear();
      afficher();
      annoncer("Toutes les données sont effacées.");
    });
  }

  /* ---------- Échange avec un autre téléphone ---------- */

  /* Une image par code, en boucle. Assez lent pour que l'autre téléphone lise chaque code. */
  const PAUSE_CODE = 220;
  let echange = null; /* l'échange ouvert : dernier paquet reçu, et arrêt de l'image ou de la caméra en cours */

  const distincts = () => Array.isArray(meta.distincts) ? meta.distincts : [];
  const pasPareils = (cles) => appliquer([], Object.assign({}, meta, { distincts: [...new Set([...distincts(), ...cles])].slice(-500) }));

  function etapeEchange(titre, contenu, ...boutons) {
    echange.arreter();
    const erreur = el("p", { className: "erreur", role: "alert", hidden: true });
    const faire = (action) => async () => { erreur.hidden = true; try { await action(); } catch (e) { erreur.textContent = e.message; erreur.hidden = false; } };
    feuille.replaceChildren(el("form", { noValidate: true, onsubmit: (ev) => ev.preventDefault() },
      el("h1", { id: "feuille-titre", tabIndex: -1, autofocus: true }, titre), contenu,
      el("div", { className: "pied" }, erreur, el("div", { className: "rang" }, bouton("Fermer", () => feuille.close()), boutons.filter(Boolean).map(([t, action, classe]) => bouton(t, faire(action), classe))))));
    if (!feuille.open) feuille.showModal();
    feuille.scrollTop = 0;
  }
  function ouvrirEchange(debut) {
    if (feuille.open) feuille.close();
    const e = echange = { recu: null, invite: null, vers: null, fichier: false, stop: null, arreter() { if (this.stop) this.stop(); this.stop = null; } };
    (debut || debutEchange)();
    feuille.addEventListener("close", () => { e.arreter(); if (echange === e) echange = null; afficher(); }, { once: true });
  }
  const sansCode = () => !E.compressible() && el("p", { className: "erreur" }, "Ce téléphone est trop ancien pour les codes. Utilise un fichier de sauvegarde.");
  function debutEchange() {
    etapeEchange("Échanger avec un autre téléphone", el("div", { className: "pile" },
      el("p", {}, "Mets les deux téléphones côte à côte. L'un montre un code, l'autre le scanne, puis on inverse. Aucun compte, aucune connexion Internet."),
      sansCode() || [bouton("Montrer mon code", montrerCode, "principal"), bouton("Scanner l'autre téléphone", scannerCode)],
      el("p", { className: "doux" }, "Une nouvelle personne, ou un téléphone encore vide ? Un admin utilise plutôt « Inviter un membre », dans les réglages."),
      el("p", { className: "doux" }, "À distance : « Envoyer mes nouveautés », dans les réglages. Pour les photos : une sauvegarde, à restaurer sur l'autre téléphone."),
      el("p", { className: "doux" }, "Ces codes contiennent des données de santé non chiffrées : ne les montre qu'à une personne de confiance, et ne les prends pas en photo.")));
  }

  /* L'admin dit qui rejoint et avec quels droits. Le code porte cette réponse : la personne invitée n'a rien à choisir. */
  function inviter() {
    /* Sans être admin, on ne peut confier que des gardes. */
    const autres = responsables().filter((p) => p.id !== responsable().id && (estAdmin() || droitsDe(p).profil === "garde"));
    const nom = el("input", { type: "text", maxLength: 40, autocomplete: "off", placeholder: "Par exemple : Mamy" }), qualite = saisieQualite(), droitsChoisis = saisieDroits(null, false);
    const neuf = el("div", { className: "pile" }, champ("Son nom", nom), qualite.noeud, droitsChoisis.noeud), rappel = el("p", {}), encore = heuresGarde("Heures de garde à donner", 6);
    const qui = choix("Qui va utiliser l'autre téléphone ?", [["", "Une nouvelle personne"], ...autres.map((p) => [p.id, nomComplet(p, droitsLus(p))]), [responsable().id, "Moi, sur un autre appareil"]], "", () => suivre());
    const suivre = () => {
      const p = doc.personnes.find((x) => x.id === qui.lire());
      neuf.hidden = !!p; rappel.hidden = !p;
      if (p) { const d = droitsDe(p); encore.noeud.hidden = !d.jusqua; rappel.textContent = p.nom + " : " + PROFILS[d.profil][0].toLowerCase() + (d.enfants ? ", pour " + deQui(d.enfants) : "") + ". " + PROFILS[d.profil][1]; }
      else encore.noeud.hidden = true;
    };
    suivre();
    etapeEchange("Inviter un membre", el("div", { className: "pile questions" }, sansCode(), qui.noeud, neuf, rappel, encore.noeud,
      el("p", { className: "doux" }, SANS_RESEAU)), ["Montrer l'invitation", async () => {
      let id = qui.lire();
      if (!id) {
        if (!nom.value.trim()) throw new Error("Écris son nom.");
        if (responsables().some((p) => R.cleNom(p.nom) === R.cleNom(nom.value))) throw new Error("Ce nom existe déjà : choisis cette personne dans la liste, ou précise le nom.");
        const profil = droitsChoisis.profil(), heures = droitsChoisis.heures(), enfants = droitsChoisis.enfants();
        id = R.nouvelId("per");
        await appliquer([{ collection: "personnes", objet: Object.assign(R.nouvelleResponsable(id, 1, meta, new Date()), { nom: nom.value.trim(), qualite: qualite.lire() }) }, ...objetsAcces(id, profil, heures, enfants)]);
      } else if (droitsDe({ id }).jusqua) await appliquer(objetsAcces(id, "garde", encore.lire()));
      echange.invite = id; echange.vers = null;
      await montrerCode();
    }, "principal"]);
  }

  /* L'écran ne doit pas s'éteindre pendant la lecture. Sans cette fonction, rien d'autre ne change. */
  async function garderAllume(e) {
    try { const v = await navigator.wakeLock.request("screen"); const avant = e.stop; e.stop = () => { if (avant) avant(); v.release().catch(() => {}); }; } catch (x) { /* facultatif */ }
  }
  /* Le secret de la famille ferme les fichiers de nouveautés. Il ne part que par QR code : entier vers un responsable permanent, sinon seulement la clé de la personne. */
  const chiffrable = () => !!(self.crypto && crypto.subtle) && E.compressible();
  const idSecret = async (secret) => (await E.cleDePersonne(secret, "")).slice(0, 12);
  async function avecCles(p, versId) {
    if (!chiffrable()) return p;
    if (!peutRegler()) return Object.assign(p, { cles: meta.cle ? "ok" : "non" });
    if (!meta.secret) await appliquer([], Object.assign({}, meta, { secret: E.nouveauSecret() }));
    p.cles = await idSecret(meta.secret);
    const lui = versId && doc.personnes.some((x) => x.id === versId) && droitsDe({ id: versId });
    if (!lui || lui.retire) return p;
    return Object.assign(p, lui.reglages ? { secret: meta.secret } : { cle: await E.cleDePersonne(meta.secret, versId) });
  }
  function clesRecues(m, d, recu) {
    const lui = recu.personneId && d.personnes.some((x) => x.id === recu.personneId) && R.droits(d, recu.personneId, new Date()), moi = R.droits(d, m.personneId, new Date());
    if (!lui || !lui.reglages) return m;
    /* Deux secrets créés chacun de leur côté : les deux téléphones gardent le même. */
    if (moi.reglages && /^[0-9a-f]{64}$/.test(recu.secret)) return Object.assign({}, m, { secret: m.secret && m.secret < recu.secret ? m.secret : recu.secret });
    return !moi.reglages && /^[0-9a-f]{64}$/.test(recu.cle) ? Object.assign({}, m, { cle: recu.cle, secret: undefined }) : m;
  }
  async function clesPretes(recu) {
    if (!recu.cles || !chiffrable()) return true;
    if (!peutRegler()) return !!meta.cle;
    return recu.cles === "ok" || recu.cles !== "non" && !!meta.secret && recu.cles === await idSecret(meta.secret);
  }
  /* Sans savoir qui va lire, un code pourrait montrer un enfant à quelqu'un avec qui il n'est pas partagé. */
  function demanderVers() {
    const autres = responsables().filter((p) => p.id !== responsable().id);
    if (echange.recu || echange.invite || echange.vers || droitsDe(responsable()).limite || !autres.some((p) => droitsDe(p).limite)) return false;
    const qui = choix("À qui est l'autre téléphone ?", [...autres.map((p) => [p.id, nomComplet(p, droitsLus(p))]), [responsable().id, "À moi aussi"]], null);
    etapeEchange("Montrer mon code", el("div", { className: "pile questions" }, qui.noeud, el("p", { className: "doux" }, "Le code ne contient que ce que cette personne peut voir.")), ["Continuer", async () => {
      if (!qui.lire()) throw new Error("Choisis une personne.");
      echange.vers = qui.lire();
      await montrerCode();
    }, "principal"]);
    return true;
  }
  async function montrerCode(bilan) {
    if (demanderVers()) return;
    const e = echange, avant = e.recu, invite = e.invite && doc.personnes.find((p) => p.id === e.invite), vers = invite ? invite.id : e.vers;
    const codes = E.cadres(await E.serrer(await avecCles(E.paquet(doc, meta, avant, new Date(), M.VERSION, distincts(), vers, { invite: !!invite }), vers || avant && avant.personneId)));
    if (echange !== e) return;
    const toile = el("canvas", { className: "code-qr", role: "img", "aria-label": "Code à scanner avec l'autre téléphone" });
    const dessiner = (texte) => {
      const q = qrcode(0, "L"); q.addData(texte, "Alphanumeric"); q.make();
      const n = q.getModuleCount(), pas = 8, marge = 4;
      toile.width = toile.height = (n + 2 * marge) * pas;
      const c = toile.getContext("2d");
      c.fillStyle = "#fff"; c.fillRect(0, 0, toile.width, toile.height);
      c.fillStyle = "#000";
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) c.fillRect((x + marge) * pas, (y + marge) * pas, pas, pas);
    };
    const secondes = Math.ceil(codes.length * PAUSE_CODE / 1000 * 1.5);
    etapeEchange(avant ? "À ton tour de montrer" : invite ? "Invitation pour " + invite.nom : "Montre ce code", el("div", { className: "pile" },
      typeof bilan === "string" && el("p", { role: "status" }, bilan),
      toile,
      el("p", {}, avant ? "Sur l'autre téléphone, touche « Scanner son code »." : invite ? "Sur l'autre téléphone, ouvre l'app et touche « Rejoindre une famille : scanner l'invitation »." : "Sur l'autre téléphone, ouvre l'échange et touche « Scanner l'autre téléphone »."),
      codes.length > 1 && el("p", { className: "doux" }, "Le code change sans arrêt, c'est normal : " + codes.length + " images à lire, " + (secondes < 5 ? "" : "environ ") + (secondes < 5 ? "quelques secondes" : secondes < 60 ? secondes + " secondes" : Math.ceil(secondes / 60) + " minutes") + "."),
      codes.length > 300 && el("p", {}, "C'est long. Un fichier de sauvegarde sera plus rapide pour cette première fois."),
      el("p", { className: "doux" }, "Si l'autre téléphone dit « Terminé », ferme cette page. Sinon, scanne le code qu'il affiche ensuite.")),
      ["Scanner son code", scannerCode, "principal"]);
    let i = 0;
    dessiner(codes[0]);
    if (codes.length > 1) { const m = setInterval(() => { i = (i + 1) % codes.length; dessiner(codes[i]); }, PAUSE_CODE); e.stop = () => clearInterval(m); }
    garderAllume(e);
  }

  async function scannerCode() {
    const e = echange, video = el("video", { muted: true, playsInline: true, autoplay: true, className: "camera" });
    const etat = el("p", { role: "status" }, "Ouverture de la caméra…"), avance = el("progress", { max: 1, value: 0, "aria-label": "Lecture" });
    etapeEchange("Scanne l'autre téléphone", el("div", { className: "pile" }, video, avance, etat), ["Montrer mon code", montrerCode]);
    const dire = (t) => { etat.textContent = t; };
    if (sansCode()) return dire(sansCode().textContent);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return dire("La caméra n'est pas disponible ici. Utilise un fichier de sauvegarde.");
    let flux, actif = true;
    const stop = e.stop = () => { actif = false; if (flux) flux.getTracks().forEach((t) => t.stop()); };
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!actif) return stop();
      video.srcObject = flux;
      await video.play();
    } catch (x) {
      console.error(x);
      if (actif) dire(x.name === "NotAllowedError" ? "L'app n'a pas accès à la caméra. Autorise-la, puis recommence. Si le téléphone ne demande plus rien, l'autorisation se change dans ses réglages." : "La caméra ne s'ouvre pas. Ferme les autres apps qui l'utilisent, puis recommence.");
      return;
    }
    garderAllume(e);
    dire("Place le code de l'autre téléphone dans le cadre.");
    const lecteur = E.lecteur(), toile = document.createElement("canvas"), c = toile.getContext("2d", { willReadFrequently: true });
    /* Seul le carré central est lu : c'est aussi ce que montre l'écran. */
    const lire = async () => {
      if (!actif) return;
      const cote = Math.min(video.videoWidth, video.videoHeight), t = Math.min(cote, 720);
      if (t) {
        toile.width = toile.height = t;
        c.drawImage(video, (video.videoWidth - cote) / 2, (video.videoHeight - cote) / 2, cote, cote, 0, 0, t, t);
        const lu = jsQR(c.getImageData(0, 0, t, t).data, t, t, { inversionAttempts: "dontInvert" });
        const r = lu && lu.data && lecteur.ajouter(lu.data);
        if (r) {
          avance.max = r.total; avance.value = r.lus;
          dire(r.fini ? "Lu. Un instant…" : r.lus + " sur " + r.total + ". Garde le téléphone immobile.");
          if (r.fini) {
            e.arreter();
            try { return await recevoirPaquet(await E.ouvrir(lecteur.octets())); }
            catch (x) { console.error(x); if (echange === e) etapeEchange("Échange interrompu", el("p", {}, x instanceof SyntaxError || x instanceof TypeError ? "La lecture a échoué. Recommence." : x.message), ["Scanner à nouveau", scannerCode, "principal"]); return; }
          }
        } else if (lu && lu.data && !lu.data.startsWith("BT1:")) dire("Ce n'est pas un code de l'app.");
      }
      setTimeout(lire, 20);
    };
    lire();
  }

  async function recevoirPaquet(recu) {
    /* Le code vient peut-être d'une autre famille suivie sur ce téléphone. */
    if (familles.length > 1 && recu && recu.doc && recu.doc.espace && E.lien(doc, recu) !== "famille") {
      const f = familles.map(familleIci).find((x) => R.memeFamille(x.doc, recu.doc));
      if (f) await montrerFamille(f.base);
    }
    const lien = E.lien(doc, recu);
    let r = E.recevoir(doc, meta, recu, M.VERSION);
    const nouveau = lien !== "famille" || accesFini();
    const invite = nouveau && r.doc.personnes.find((p) => p.id === recu.invite && !p.suivi.supprimeLe);
    if (lien === "vide" && !invite) throw new Error("Ce code n'est pas une invitation. Sur l'autre téléphone, un admin ouvre les réglages, puis touche « Inviter un membre ».");
    /* Un code préparé pour quelqu'un d'autre peut être incomplet, ou montrer un enfant qui n'est pas partagé ici. */
    const pour = recu.pour && r.doc.personnes.find((p) => p.id === recu.pour), reunis = r.doc.espace.reunis || [];
    if (lien === "famille" && !invite && recu.pour && recu.pour !== meta.personneId && !reunis.some((x) => x.de === meta.personneId && x.vers === recu.pour || x.de === recu.pour && x.vers === meta.personneId))
      throw new Error("Ce code est préparé pour " + (pour ? pour.nom : "une autre personne") + ", pas pour " + responsable().nom + ". Rien n'a été modifié.");
    const aPart = async () => {
      await ajouterFamille();
      try { await recevoirPaquet(recu); } catch (e) { await toutVider(); throw e; }
    };
    if (lien === "autre" && invite && !R.droits(recu.doc, invite.id, new Date()).reglages) return etapeEchange("Ajouter une famille ?", el("div", { className: "pile" },
      el("p", {}, "Ce téléphone suit déjà : " + nomFamille(doc, meta) + "."),
      el("p", {}, "Cette invitation concerne une autre famille : " + (new Intl.ListFormat("fr").format(recu.doc.enfants.map((x) => x.prenom)) || "aucun enfant") + "."),
      el("p", {}, "Les deux restent séparées. Aucune ne voit que tu suis l'autre, et la fin d'une garde ne touche que sa famille.")), ["Ajouter à part", aPart, "principal"]);
    const suite = async () => {
      if (invite && lien === "autre") {
        /* Les droits viennent de celui qui invite : ceux que ce téléphone s'était donnés ne comptent plus. */
        r = E.recevoir(Object.assign({}, doc, { acces: [], personnes: doc.personnes.map((p) => p.id === responsable().id ? reviser(p, { supprimeLe: R.versIso(new Date()) }) : p) }), meta, recu, M.VERSION);
      }
      echange.recu = recu;
      await integrer(r, recu, invite);
    };
    if (lien !== "autre") return suite();
    const noms = (l) => new Intl.ListFormat("fr").format(l.map((x) => x.prenom)) || "aucun enfant";
    etapeEchange("Réunir deux suivis ?", el("div", { className: "pile" },
      el("p", {}, "Ces deux téléphones ont chacun commencé leur propre suivi."),
      el("p", {}, "Ici : " + noms(doc.enfants) + ". Là-bas : " + noms(recu.doc.enfants) + "."),
      invite ? el("p", {}, "Tu es invité(e) comme " + nomComplet(invite) + ". Les droits viennent de l'autre téléphone : " + (R.droits(recu.doc, invite.id, new Date()).admin ? "tu seras admin." : "tu seras responsable permanent, sans pouvoir donner des droits."))
        : el("p", {}, "Les admins des deux suivis restent admins."),
      el("p", {}, "Les réunir garde tout ce qui est noté des deux côtés. Cela ne se défait pas : en cas de doute, fais d'abord une sauvegarde."),
      invite && el("p", {}, "« Garder à part » suit les deux familles sur ce téléphone, sans rien mélanger.")),
      invite && ["Garder à part", aPart], ["Réunir", suite, "principal"]);
  }

  /* Écrit d'abord sur l'appareil. Les questions viennent après : rien de reçu ne peut donc se perdre. */
  async function integrer(r, recu, invite) {
    const avant = doc, reunis = new Map((r.doc.espace.reunis || []).map((x) => [x.de, x.vers]));
    let moi = meta.personneId;
    for (let i = 0; reunis.has(moi) && i <= reunis.size; i++) moi = reunis.get(moi);
    const m = Object.assign({}, meta, invite ? { personneId: invite.id, membre: true } : { personneId: moi }, { distincts: [...new Set([...distincts(), ...(recu.distincts || []).filter((x) => typeof x === "string")])].slice(-500) });
    if (recu.resume && recu.le) m.contacts = Object.fromEntries([...Object.entries(meta.contacts || {}).filter(([id]) => id !== recu.appareilId).slice(-11), [recu.appareilId, { personneId: recu.personneId, le: recu.le, resume: recu.resume }]]);
    const ici = clesRecues(E.confirme(m, recu), r.doc, recu);
    await garderTout(E.alleger(r.doc, ici, R.droits(r.doc, ici.personneId, new Date())), ici);
    const suite = async () => {
      for (const c of ["enfants", "personnes"]) {
        const paire = E.memesFiches(doc, c, distincts())[0];
        if (paire && peutRegler()) return demanderFiche(c, paire, suite);
      }
      const doubles = E.doublons(avant, doc, r.nouveaux, distincts());
      const apres = () => reglerGarde(recu, async () => finEchange(r, recu, await clesPretes(recu)));
      return doubles.length && droitsDe(responsable()).noter ? demanderDoublons(doubles, apres) : apres();
    };
    if (accesFini()) {
      const d = droitsDe(responsable()), dus = E.aRendre(doc, meta).length;
      if (dus) return etapeEchange(d.retire ? "Accès retiré" : "Garde terminée", el("p", {}, texteDus(dus) + (echange.fichier ? " Renvoie-les à un parent." : " Montre ton code, puis scanne encore celui du parent.")), repondre());
      /* Retirée par un parent, et tout est rendu : une garde ne laisse rien derrière elle. */
      if (d.retire && d.profil === "garde" && meta.membre) {
        await toutVider();
        return etapeEchange("Garde terminée", el("p", { role: "status" }, "✓ Tes saisies sont rendues, et les données de la famille sont effacées de ce téléphone. Merci !"));
      }
      return etapeEchange(d.retire ? "Accès retiré" : "Garde terminée", el("p", { role: "status" }, "✓ Tes saisies sont rendues." + (d.retire ? "" : " L'app reprendra quand un parent te redonnera des heures.")));
    }
    if (!invite) return suite();
    const d = droitsDe(responsable());
    etapeEchange("Bienvenue, " + responsable().nom, el("div", { className: "pile" },
      el("p", {}, "Tes droits : " + droitsLus(responsable()) + "."), el("p", { className: "doux" }, PROFILS[d.profil][1])), ["Continuer", suite, "principal"]);
  }
  /* La réponse prend le même chemin que ce qu'on vient de recevoir : un code, ou un fichier. */
  const repondre = () => echange.fichier ? ["Envoyer mes nouveautés", () => envoyerNouveautes(), "principal"] : ["Montrer mon code", () => montrerCode(), "principal"];
  async function garderTout(nouveau, m) {
    const s = stockage;
    try { await s.remplacer(nouveau, m); } catch (e) { console.error(e); throw new Error("L'enregistrement a échoué : rien n'a changé. Vérifie l'espace libre du téléphone, puis réessaie."); }
    if (s !== stockage) return;
    doc = nouveau; meta = m;
    afficher();
  }

  function demanderFiche(collection, [a, b], suite) {
    const enfant = collection === "enfants", nom = a.prenom || a.nom;
    etapeEchange(nom + " existe deux fois", el("p", {}, enfant ? "Les deux téléphones ont chacun une fiche « " + nom + " ». Est-ce le même enfant ? Si oui, tout son historique est réuni. Cela ne se défait pas."
      : "Les deux téléphones ont chacun un responsable « " + nom + " ». Est-ce la même personne ?"),
      ["Non, deux différents", async () => { await pasPareils([E.cleDe(a, b)]); await suite(); }],
      [enfant ? "Oui, le même" : "Oui, la même", async () => {
        const n = R.reunir(doc, collection, a, b, meta, new Date()), garde = n[collection].find((o) => o.id === a.id || o.id === b.id);
        await garderTout(n, [a.id, b.id].includes(meta.personneId) ? Object.assign({}, meta, { personneId: garde.id }) : meta);
        await suite();
      }, "principal"]);
  }

  const quandCourt = (e) => new Date(e.debut).toLocaleString("fr-BE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const enUneLigne = (e) => texte(e).filter(Boolean).join(", ") + (e.note ? " · " + e.note : "");
  function demanderDoublons(paires, suite) {
    const questions = paires.map(([a, b]) => ({ a, b, c: choix(enfantDe(a.enfantId).prenom, [["a", "Garder : " + quandCourt(a) + ", " + enUneLigne(a) + " (ce téléphone)"], ["b", "Garder : " + quandCourt(b) + ", " + enUneLigne(b) + " (l'autre téléphone)"], ["deux", "Ce sont deux choses différentes : garder les deux"]], null) }));
    etapeEchange("Noté deux fois ?", el("div", { className: "pile questions" },
      el("p", {}, "Ces saisies se ressemblent et viennent de deux téléphones. Si c'est la même chose, notée par deux personnes, garde-en une seule : sinon, elle compterait deux fois."), questions.map((q) => el("section", { className: "bloc" }, q.c.noeud))), ["Continuer", async () => {
      if (questions.some((q) => !q.c.lire())) throw new Error("Réponds à chaque question.");
      const le = R.versIso(new Date()), retirer = (e) => reviser(courant(e), { supprimeLe: le });
      await pasPareils(questions.filter((q) => q.c.lire() === "deux").map((q) => E.cleDe(q.a, q.b)));
      await changer(questions.filter((q) => q.c.lire() !== "deux").map((q) => retirer(q.c.lire() === "a" ? q.b : q.a)));
      await suite();
    }, "principal"]);
  }

  /* Le parent vient de lire le code d'une garde : c'est le moment de redonner des heures, ou de finir. */
  function reglerGarde(recu, suite) {
    const p = responsables().find((x) => x.id === recu.personneId), d = p && droitsDe(p);
    if (!d || d.profil !== "garde" || !peutRegler()) return suite();
    const heures = heuresGarde("Heures à donner", 6), rang = (b, note) => el("section", { className: "bloc" }, b, el("p", { className: "doux" }, note));
    const faire = (action) => () => essayer(async () => { await action(); await suite(); });
    etapeEchange("Garde de " + p.nom, el("div", { className: "pile" },
      el("p", { role: "status" }, "✓ Ses saisies sont reçues. " + (d.fini ? "La garde est terminée depuis le " : "La garde est prévue jusqu'au ") + quandCourt({ debut: d.jusqua }) + "."),
      el("section", { className: "bloc" }, heures.noeud, bouton(d.fini ? "Redonner ces heures" : "Ajouter ces heures", faire(async () => { await appliquer(objetsAcces(p.id, "garde", heures.lire())); }), "principal")),
      rang(bouton("Finir et effacer son téléphone", faire(async () => { await appliquer([{ collection: "personnes", objet: reviser(p, { supprimeLe: R.versIso(new Date()) }) }]); }), "danger"), "Retire " + p.nom + " de la famille. Quand son téléphone aura lu ton code, il effacera les données de la famille. Tu gardes toutes ses saisies.")),
      ["Ne rien changer", async () => suite()]);
  }

  function finEchange(r, recu, cles) {
    const { ajoutes, misAJour } = r.bilan, pluriel = (n, un, plusieurs) => n + " " + (n > 1 ? plusieurs : un);
    const bilan = ajoutes || misAJour || r.enConflit.length ? "Reçu : " + [ajoutes && pluriel(ajoutes, "ajout", "ajouts"), misAJour && pluriel(misAJour, "changement", "changements"), r.enConflit.length && pluriel(r.enConflit.length, "différence", "différences")].filter(Boolean).join(", ") + "." : r.changements.length ? "Reçu : les fiches à jour." : "Rien de nouveau à recevoir.";
    const conflits = r.enConflit.map((id) => doc.evenements.find((e) => e.id === id)).filter((e) => e && e.ecartee);
    const h = recu.le ? E.decalage(recu, new Date()) : 0, sansPhoto = doc.enfants.filter((e) => e.photoEnAttente);
    const etatDe = (e) => e.suivi.supprimeLe ? "supprimé" : quandCourt(e) + ", " + enUneLigne(e);
    const autre = doc.personnes.find((p) => p.id === recu.personneId), parti = autre && droitsDe(autre).fini && autre;
    const remarques = [
      parti && el("p", {}, "L'accès de " + parti.nom + " est terminé : ta réponse ne lui envoie plus de saisies. Elle confirme seulement que les siennes sont reçues."),
      conflits.length > 0 && el("p", {}, "Ces saisies ont été changées sur les deux téléphones. L'app garde une suppression, sinon le changement le plus récent. Tu peux prendre l'autre version."),
      ...conflits.map((e) => {
        const bloc = el("section", { className: "bloc" }, el("strong", {}, enfantDe(e.enfantId).prenom), el("p", {}, "Gardé : " + etatDe(e)), el("p", {}, "Autre version : " + etatDe(e.ecartee)),
          bouton("Prendre l'autre version", () => essayer(async () => {
            await changer([reviser(courant(e), Object.assign(retour(e.ecartee), { supprimeLe: e.ecartee.suivi.supprimeLe }))]);
            bloc.replaceChildren(el("p", { role: "status" }, "✓ L'autre version est reprise : " + etatDe(courant(e)) + "."));
          })));
        return bloc;
      }),
      !echange.fichier && h !== 0 && Math.abs(h) < 1440 && el("p", {}, "⚠ L'heure des deux téléphones semble différer d'environ " + R.duree(Math.abs(h) * 60000) + ". Vérifie-la dans leurs réglages : sinon, des saisies seront mal placées."),
      (r.supprimesAilleurs || []).length > 0 && el("p", {}, new Intl.ListFormat("fr").format(r.supprimesAilleurs.map((e) => e.prenom)) + " : supprimé définitivement sur l'autre téléphone, mais gardé ici. Tu peux aussi le supprimer dans les réglages."),
      sansPhoto.length > 0 && el("p", { className: "doux" }, "Une photo récente de " + new Intl.ListFormat("fr").format(sansPhoto.map((e) => e.prenom)) + " n'a pas suivi : les codes ne transportent pas les photos. Un fichier de sauvegarde le fait.")
    ].filter(Boolean);
    if (!recu.resume) return etapeEchange("Les deux suivis sont réunis", el("div", { className: "pile" }, el("p", { role: "status" }, "✓ " + bilan), el("p", { className: "doux" }, "L'autre téléphone n'a pas encore ce qui est noté ici. Envoie-lui une sauvegarde de ce téléphone, ou échangez par code."), remarques));
    if (E.fini(doc, meta, recu, new Date()) && (echange.fichier || cles)) return etapeEchange("Terminé", el("div", { className: "pile" }, el("p", { role: "status" }, (droitsDe(responsable()).limite ? "✓ Tes saisies sont rendues, et tu as celles de la famille. " : "✓ Les deux téléphones ont les mêmes données. ") + bilan), el("p", {}, echange.fichier ? "Il n'y a rien à renvoyer." : "Tu peux fermer cette page sur les deux."), remarques));
    if (echange.fichier) return etapeEchange("C'est reçu", el("div", { className: "pile" }, el("p", { role: "status" }, "✓ " + bilan), el("p", {}, "Il reste à renvoyer un fichier : il contient ce qui manque à l'autre téléphone, et confirme que le sien est lu."), remarques), repondre());
    if (!remarques.length) return montrerCode("✓ " + bilan);
    etapeEchange("Encore une étape", el("div", { className: "pile" }, el("p", { role: "status" }, "✓ " + bilan), remarques), repondre());
  }

  /* ---------- Envoyer mes nouveautés, par fichier ---------- */

  function envoyerNouveautes() {
    if (!chiffrable()) return etapeEchange("Envoyer mes nouveautés", el("p", {}, "Ce téléphone est trop ancien pour les fichiers chiffrés. Utilise une sauvegarde."));
    const moi = responsable(), reglages = peutRegler();
    if (!reglages && !meta.cle) return etapeEchange("Envoyer mes nouveautés", el("p", {}, "Il manque la clé de la famille. Fais d'abord un échange par QR code avec un responsable permanent : ensuite, les fichiers marcheront à distance."));
    const dernier = echange.recu && echange.recu.personneId, autres = doc.personnes.filter((p) => p.id !== moi.id && (!p.suivi.supprimeLe || p.id === dernier));
    const qui = reglages && choix("Pour qui ?", [...autres.map((p) => [p.id, nomComplet(p, p.suivi.supprimeLe ? "retiré" : droitsLus(p))]), [moi.id, "Moi, sur un autre appareil"]], dernier || (autres.length === 1 ? autres[0].id : null));
    etapeEchange("Envoyer mes nouveautés", el("div", { className: "pile questions" }, qui && qui.noeud,
      el("p", {}, reglages ? "Le fichier contient seulement ce que cette personne peut voir, et ce qui a changé depuis votre dernier échange." : "Le fichier contient ce que tu as noté et que la famille n'a pas encore confirmé."),
      el("p", { className: "doux" }, "Il est chiffré : seule cette famille peut l'ouvrir, dans l'app. L'autre personne doit avoir déjà fait un échange par QR code avec la famille. Les photos n'y sont pas.")), ["Préparer le fichier", async () => {
      const vers = reglages ? qui.lire() : null;
      if (reglages && !vers) throw new Error("Choisis une personne.");
      const contacts = Object.entries(meta.contacts || {}).filter(([, c]) => !vers || c.personneId === vers).map(([appareilId, c]) => Object.assign({ appareilId }, c));
      /* La clé ne part jamais dans un fichier. */
      const p = E.paquet(doc, meta, echange.recu, new Date(), M.VERSION, distincts(), vers, { contacts });
      if (reglages && !meta.secret) await appliquer([], Object.assign({}, meta, { secret: E.nouveauSecret() }));
      const contenu = await E.sceller(p, reglages ? await E.cleDePersonne(meta.secret, vers) : meta.cle, vers || moi.id);
      const fichier = new File([contenu], "babytracker-nouveautes-" + pourChamp(new Date()).replace(/[T:]/g, "-") + ".txt", { type: "text/plain" });
      const n = p.doc.evenements.length;
      etapeEchange("Le fichier est prêt", el("div", { className: "pile" },
        el("p", { role: "status" }, (n ? n + (n > 1 ? " saisies" : " saisie") : "Aucune nouvelle saisie") + ", " + Math.ceil(fichier.size / 1024) + " Ko."),
        el("p", {}, "Envoie-le par messagerie ou par mail. L'autre personne l'enregistre sur son téléphone, puis touche « Ouvrir un fichier reçu » dans les réglages de l'app."),
        el("p", { className: "doux" }, "Tes saisies restent aussi sur ce téléphone. Si le fichier se perd, envoie simplement un nouveau.")), ["Envoyer le fichier", async () => { if (await donnerFichier(fichier)) { feuille.close(); annoncer("Fichier remis. Demande le sien en retour."); } }, "principal"]);
    }, "principal"]);
  }

  function choisirFichier(accept, action) {
    const entree = el("input", { type: "file", accept, hidden: true });
    entree.addEventListener("cancel", () => entree.remove());
    entree.addEventListener("change", () => essayer(async () => {
      const fichier = entree.files[0];
      entree.remove();
      if (!fichier) return;
      let x;
      try { x = JSON.parse(await fichier.text()); } catch (e) { throw new Error("Ce fichier n'est pas lisible. Rien n'a été modifié."); }
      await action(x);
    }));
    document.body.append(entree);
    entree.click();
  }
  const ouvrirRecu = () => choisirFichier(".txt,text/plain,.json,application/json", (x) => {
    if (!E.estScelle(x)) throw new Error("Ce n'est pas un fichier de nouveautés. Pour une sauvegarde, touche « Restaurer une sauvegarde » dans la partie admin des réglages.");
    return ouvrirNouveautes(x);
  });
  async function ouvrirNouveautes(x) {
    const f = familles.map(familleIci).find(({ doc: d }) => [d.espace.id, ...(d.espace.anciens || [])].includes(x.espace));
    if (!f) throw new Error("Ce fichier vient d'une famille que ce téléphone ne suit pas. Il faut d'abord scanner une invitation.");
    if (f.base !== base) await montrerFamille(f.base);
    const recu = await E.desceller(x, async (id) => meta.secret && peutRegler() ? E.cleDePersonne(meta.secret, id) : id === meta.personneId ? meta.cle : null);
    ouvrirEchange(() => {});
    echange.fichier = true;
    try { await recevoirPaquet(recu); } catch (e) { feuille.close(); throw e; }
  }

  /* ---------- Démarrage ---------- */

  const pourQui = el("p", { className: "pour" });
  function afficher() {
    reglerThemes();
    doc.enfants = R.trierEnfants(doc.enfants);
    if (vue === "fiche" && !actifs().some((e) => e.id === fiche)) vue = "accueil";
    const fini = accesFini();
    document.body.classList.toggle("fini", fini);
    if (fini) vue = "accueil";
    const accueil = !fini && vue === "accueil" && actifs().length > 0;
    const ecrans = { fiche: ecranFiche, historique: ecranHistorique, reglages: ecranReglages, aide: ecranAide };
    ecran.replaceChildren(...(fini ? ecranFini : ecrans[vue] || (accueil ? ecranAccueil : ecranBienvenue))());
    document.body.classList.toggle("plein", vue === "historique" && mode !== "liste");
    dessinerVue();
    /* Les mêmes boutons sur la fiche : là, ils ne notent que pour cet enfant, sans toucher à la sélection de l'accueil. */
    barre.hidden = !accueil && vue !== "fiche" || !droitsDe(responsable()).noter;
    const concernes = vue === "fiche" ? [enfantDe(fiche)].filter(Boolean) : actifs();
    const boutons = [...barre.querySelectorAll("[data-genre]")];
    for (const b of boutons) {
      const genre = b.dataset.genre, couche = genre === "couche";
      b.hidden = !themeVu(genre) || couche && concernes.length > 0 && concernes.every((e) => e.proprete === "propre");
      if (b.hidden) continue;
      const cles = couche && concernes.some((e) => ["pot", "jour"].includes(e.proprete)) ? ["lange", "pot"] : logosGenre(genre);
      b.firstChild.replaceChildren(...cles.map((c) => logo(c, [0, 30, couche ? 21 : 23, 16][cles.length])));
      if (genre === "soin") b.setAttribute("aria-label", "+ " + ["soin", "temperature", "medicament"].filter(vu).map((c, i) => i ? LOGOS[c][0].toLowerCase() : LOGOS[c][0]).join(", "));
    }
    const combien = boutons.filter((b) => !b.hidden).length;
    barre.lastChild.classList.toggle("serre", combien > 6);
    barre.lastChild.classList.toggle("large", combien < 4);
    if (!combien) barre.hidden = true;
    const choisis = (vue === "fiche" ? [enfantDe(fiche)] : selection()).map((e) => e.prenom);
    pourQui.hidden = actifs().length < 2;
    pourQui.textContent = choisis.length ? "Pour : " + new Intl.ListFormat("fr").format(choisis) : "Aucun enfant choisi : touche une carte.";
  }

  async function recharger() {
    const s = stockage, lu = await s.charger();
    if (!lu) return false;
    if (s !== stockage) return true;
    doc = R.migrer(lu.doc); meta = lu.meta;
    /* Avant 0.6.0, ce réglage était enregistré autrement : on le reporte sur la personne. */
    if ("utilisateur" in meta) {
      const { utilisateur, ...reste } = meta;
      const p = doc.personnes.find((x) => x.id === meta.personneId);
      const objet = p && utilisateur ? R.reviser(p, { allaite: utilisateur === "mere" }, meta, new Date()) : null;
      await stockage.enregistrer(objet ? [{ collection: "personnes", objet }] : [], reste);
      if (objet) doc.personnes = doc.personnes.map((x) => x.id === objet.id ? objet : x);
      meta = reste;
    }
    return true;
  }

  function saisirDepuisBarre(genre) {
    if (vue !== "fiche") {
      const choisis = selection();
      if (genre === "couche" && choisis.length && choisis.every((e) => e.proprete === "propre")) return annoncer(new Intl.ListFormat("fr").format(choisis.map((e) => e.prenom)) + (choisis.length > 1 ? " sont propres" : " est propre") + " : pas de couche à noter.");
      return ouvrirSaisie(genre);
    }
    const enfant = enfantDe(fiche);
    /* S'il dort déjà, « Sommeil » ouvre ce sommeil pour noter le réveil. */
    const enCours = genre === "sommeil" && R.resumeEnfant(doc.evenements, enfant.id, new Date()).sommeilEnCours;
    return enCours ? ouvrirSaisie("sommeil", enCours, true) : ouvrirSaisie(genre, null, false, null, enfant);
  }

  async function demarrer() {
    /* Le même logo que dans l'historique et la frise, avec un mot court. Le nom complet reste lu à voix haute. */
    barre.append(pourQui, el("div", { className: "rang" }, [["couche", "Couche"], ["repas", "Repas"], ["sommeil", "Sommeil"], ["loisir", "Loisir"], ["humeur", "Humeur"], ["hygiene", "Hygiène"], ["soin", "Soin"]]
      .map(([genre, mot]) => el("button", { type: "button", className: "bouton saisie", "data-genre": genre, "aria-label": "+ " + mot, onclick: () => saisirDepuisBarre(genre) },
        el("span", { className: "logos" }), el("span", {}, mot)))));
    try {
      await chargerFamilles();
      if (!(await recharger())) {
        const neuf = R.documentVide(new Date());
        await stockage.remplacer(neuf.doc, neuf.meta);
        doc = neuf.doc; meta = neuf.meta;
        familles = [{ base, doc, meta }];
      }
    } catch (e) {
      console.error(e);
      ecran.replaceChildren(entete("Stockage indisponible"), el("p", {}, "L'app ne peut pas enregistrer de données ici. La navigation privée bloque parfois le stockage : ouvre l'app dans une fenêtre normale."));
      return;
    }
    afficher();
    setInterval(() => { if ((vue === "accueil" || vue === "fiche") && !feuille.open && !document.hidden && Date.now() - derniereGlisse > 3000) afficher(); }, 30000);
    verifierRappels();
    /* La fin d'une garde bloque l'app même si un autre écran est ouvert. */
    setInterval(() => { if (accesFini() && !document.body.classList.contains("fini") && !echange) { if (feuille.open) feuille.close(); afficher(); } }, 15000);
    setInterval(verifierRappels, 15000);
    addEventListener("resize", dessinerVue);
    I.surChangement((installee) => {
      if (!feuille.open) afficher();
      if (installee) annoncer("L'app est installée. Ouvre-la avec son icône.");
    });
    document.addEventListener("visibilitychange", async () => {
      if (document.hidden) ouvert = false;
      if (document.hidden || feuille.open) return;
      try { await recharger(); afficher(); } catch (e) { console.error(e); }
      chercherMaj();
    });
    if (M.vientDeSeFaire()) annoncer("L'app est à jour : version " + M.VERSION + ".");
    chercherMaj();
    if (M.possible()) {
      navigator.serviceWorker.register("sw.js").catch((e) => console.error(e));
    }
  }
  demarrer();
})();
