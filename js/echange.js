/* L'échange entre deux téléphones, sans Internet : ce qu'on envoie, et comment on le découpe en QR codes.
   Aucune dépendance à l'écran. Un « paquet » contient les fiches, les saisies qui manquent sans doute à l'autre,
   et un résumé de tout ce que ce téléphone connaît : l'autre sait ainsi exactement quoi renvoyer.
   La même chose pourra servir par un fichier ou par un cloud. */
(function (racine, fabrique) {
  if (typeof module === "object" && module.exports) module.exports = fabrique(require("./regles.js"));
  else racine.Echange = fabrique(racine.Regles);
})(typeof self !== "undefined" ? self : this, function (R) {
  "use strict";

  const FORMAT = 1;
  const JOUR = 86400000;
  const RECENT = 2 * JOUR;   /* envoyé d'office au premier code */
  const DETAIL = 45 * JOUR;  /* résumé jour par jour ; avant, mois par mois */

  /* FNV-1a, 32 bits : sert à repérer une différence, pas à protéger. */
  function empreinte(texte) {
    let h = 0x811c9dc5;
    for (let i = 0; i < texte.length; i++) h = Math.imul(h ^ texte.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  const court = (n) => n.toString(36);

  /* ---------- Résumé : une empreinte par enfant et par jour ---------- */

  const sansPhoto = (o) => { const n = Object.assign({}, o); delete n.photo; delete n.photoCle; delete n.photoEnAttente; return n; };
  /* La date d'enregistrement ne change jamais, contrairement à l'heure notée : une saisie reste dans la même case. */
  function caseDe(collection, o, depuis) {
    const enfant = collection === "enfants" ? o.id : o.enfantId || "";
    if (collection !== "evenements") return enfant + "|" + collection;
    const jour = (o.suivi.creeLe || "").slice(0, 10);
    return enfant + "|" + (jour >= depuis ? jour : jour.slice(0, 7));
  }
  function resume(doc, depuis) {
    const cases = {};
    const ajouter = (cle, texte) => { cases[cle] = ((cases[cle] || 0) ^ empreinte(texte)) >>> 0; };
    for (const c of R.COLLECTIONS) for (const o of doc[c]) ajouter(caseDe(c, o, depuis), R.stable(c === "enfants" ? sansPhoto(o) : o));
    ajouter("|espace", R.stable([doc.espace.id, doc.espace.nom, doc.espace.anciens || [], doc.espace.reunis || []]));
    for (const k of Object.keys(cases)) cases[k] = court(cases[k]);
    return { depuis, cases };
  }
  /* Les cases qui diffèrent, sans compter les enfants supprimés définitivement d'un côté : c'est un choix, pas un retard. */
  function ecarts(ici, autre, ignores) {
    return [...new Set([...Object.keys(ici.cases), ...Object.keys(autre.cases)])].filter((k) => ici.cases[k] !== autre.cases[k] && !ignores.has(k.split("|")[0]));
  }
  const supprimes = (doc) => (doc.espace.supprimes || []).map((x) => x.enfantId);
  const ignoresAvec = (doc, paquet) => new Set([...supprimes(doc), ...(paquet ? supprimes(paquet.doc) : [])]);
  /* Vrai si l'autre téléphone, d'après son résumé, a exactement les mêmes données. */
  const pareils = (doc, paquet) => !!paquet.resume && !ecarts(resume(doc, paquet.resume.depuis), paquet.resume, ignoresAvec(doc, paquet)).length;

  /* ---------- Paquet ---------- */

  /* Ce qu'une personne peut voir : ses enfants seulement, et pour une garde, ce qui touche ses heures. */
  const visible = (e, droits) => (!droits.enfants || droits.enfants.includes(e.enfantId)) &&
    (!droits.depuis || Date.parse(e.fin || e.debut) >= Date.parse(droits.depuis) || e.type === "sommeil" && !e.fin && !e.suivi.supprimeLe);
  /* Les saisies faites sur ce téléphone, que personne n'a encore reçues. « rendu » : l'heure du dernier envoi dont un autre a confirmé la lecture.
     Les heures s'arrêtent à la seconde : dans le doute, une saisie est renvoyée. */
  const aRendre = (doc, meta) => doc.evenements.filter((e) => e.suivi.appareilId === meta.appareilId && !(meta.rendu && Date.parse(e.suivi.modifieLe) < Date.parse(meta.rendu)));
  function confirme(meta, recu) {
    const le = recu.avec === meta.appareilId ? recu.repond : (recu.recus || {})[meta.appareilId];
    return le && !(meta.rendu && Date.parse(meta.rendu) >= Date.parse(le)) ? Object.assign({}, meta, { rendu: le }) : meta;
  }
  const sansPrevus = (s, garde) => (s.prevus || []).every((p) => garde(p.enfantId)) ? s : Object.assign({}, s, { prevus: s.prevus.filter((p) => garde(p.enfantId)) });
  /* Un téléphone limité ne conserve que ce qu'il peut voir, et ce qu'il doit encore rendre. Ce n'est pas une suppression : aucune trace n'en est gardée. */
  function alleger(doc, meta, droits) {
    if (!droits.limite) return doc;
    const dus = new Set(aRendre(doc, meta).map((e) => e.id)), evenements = doc.evenements.filter((e) => dus.has(e.id) || visible(e, droits));
    if (!droits.enfants) return Object.assign({}, doc, { evenements });
    const encore = new Set([...droits.enfants, ...evenements.map((e) => e.enfantId)]), garde = (id) => encore.has(id);
    return Object.assign({}, doc, { evenements, enfants: doc.enfants.filter((e) => garde(e.id)), soins: doc.soins.filter((s) => !s.enfantId || garde(s.enfantId)).map((s) => sansPrevus(s, garde)) });
  }

  /* Le suivi tel que cette personne peut le recevoir : rien ne doit laisser deviner un enfant qui n'est pas partagé avec elle. */
  function pourPersonne(doc, id, droits, evenements) {
    const e = doc.espace, moi = (x) => x === id;
    /* L'accès est terminé : seulement l'état de cet accès. */
    if (droits.fini) return Object.assign({}, doc, { espace: Object.assign({}, e, { supprimes: undefined, reunis: undefined }), fratries: [], enfants: [], appareils: [], soins: [], evenements: [],
      personnes: doc.personnes.filter((p) => moi(p.id)), acces: doc.acces.filter((a) => moi(a.personneId)).map((a) => Object.assign({}, a)) });
    if (!droits.enfants) return Object.assign({}, doc, { evenements });
    const garde = (x) => droits.enfants.includes(x), auteurs = new Set(evenements.map((x) => x.suivi.auteurId)), admins = new Set(R.admins(doc).map((p) => p.id));
    const personnes = doc.personnes.filter((p) => moi(p.id) || admins.has(p.id) || auteurs.has(p.id)), la = new Set(personnes.map((p) => p.id));
    const enfants = doc.enfants.filter((x) => garde(x.id));
    /* Un soin « pour tous » qui n'a jamais servi à ces enfants pourrait en révéler un autre. */
    const notes = new Set(doc.evenements.filter((x) => garde(x.enfantId) && x.details && x.details.nom).map((x) => R.cleNom(x.details.nom)));
    return Object.assign({}, doc, { enfants, personnes, appareils: [],
      espace: Object.assign({}, e, { supprimes: e.supprimes && e.supprimes.filter((x) => garde(x.enfantId)), reunis: e.reunis && e.reunis.filter((x) => garde(x.vers) || la.has(x.vers)) }),
      evenements: evenements.map((x) => x.ecartee && !garde(x.ecartee.enfantId) ? Object.assign({}, x, { ecartee: undefined }) : x),
      fratries: doc.fratries.filter((f) => enfants.some((x) => x.fratrieId === f.id)),
      acces: doc.acces.filter((a) => la.has(a.personneId)).map((a) => moi(a.personneId) || !a.enfantIds ? a : Object.assign({}, a, { enfantIds: undefined })),
      soins: doc.soins.filter((s) => s.enfantId ? garde(s.enfantId) : (s.prevus || []).some((p) => garde(p.enfantId)) || notes.has(R.cleNom(s.nom))).map((s) => sansPrevus(s, garde)) });
  }

  /* « recu » : le dernier paquet de l'autre téléphone, ou null au premier code. « vers » : la personne à qui ce paquet est destiné, si on la connaît déjà.
     « o.invite » : elle rejoint la famille avec ce code. « o.contacts » : pour un fichier, ce que ses téléphones avaient aux derniers échanges. */
  function paquet(doc, meta, recu, maintenant, version, distincts, vers, o) {
    const { invite, contacts } = o || {};
    const depuis = R.versIso(+maintenant - DETAIL).slice(0, 10);
    const ignores = ignoresAvec(doc, recu);
    const lecteur = vers || recu && recu.personneId, connu = lecteur && doc.personnes.some((p) => p.id === lecteur);
    const siens = connu ? R.droits(doc, lecteur, maintenant) : null, miens = R.droits(doc, meta.personneId, maintenant);
    const manque = (r) => { const la = new Set(ecarts(resume(doc, r.depuis), r, ignores)); return (e) => la.has(caseDe("evenements", e, r.depuis)); };
    let envoyer;
    if (siens && siens.fini) envoyer = () => false;
    else if (miens.limite) { const dus = new Set(aRendre(doc, meta).map((e) => e.id)); envoyer = (e) => dus.has(e.id); }
    else if (siens && siens.depuis) envoyer = (e) => !(recu && recu.liste && recu.liste[e.id] === marque(e));
    else if (contacts) { const l = contacts.map((c) => manque(c.resume)); envoyer = (e) => !l.length || l.some((f) => f(e)); }
    else if (recu) envoyer = manque(recu.resume);
    else envoyer = (e) => Date.parse(e.suivi.modifieLe) > +maintenant - RECENT;
    const evenements = doc.evenements.filter((e) => !ignores.has(e.enfantId) && envoyer(e) && (!siens || visible(e, siens)));
    let d = siens ? pourPersonne(doc, lecteur, siens, evenements) : Object.assign({}, doc, { evenements });
    /* Un téléphone limité ne rend que ses saisies, et les soins qu'il a ajoutés à la liste : ses fiches ne sont qu'une copie partielle. */
    if (miens.limite) d = Object.assign({}, d, { fratries: [], enfants: [], personnes: [], acces: [], appareils: [], soins: doc.soins.filter((s) => s.suivi.appareilId === meta.appareilId && s.suivi.revision === 1),
      espace: Object.assign({}, doc.espace, { supprimes: undefined, reunis: undefined }) });
    /* Les photos sont trop lourdes pour un QR code : seule leur empreinte part, pour savoir s'il en manque une. */
    d.enfants = d.enfants.map((e) => Object.assign(sansPhoto(e), e.photoEnAttente ? {} : { photoCle: e.photo ? court(empreinte(e.photo)) : null }));
    const filtre = siens && (siens.limite || siens.fini);
    return Object.assign({ format: FORMAT, version, le: R.versIso(maintenant), appareilId: meta.appareilId, personneId: meta.personneId, doc: d,
      resume: filtre ? { depuis, cases: {} } : resume(doc, depuis), distincts: filtre ? [] : distincts || [] },
      recu && recu.le && { avec: recu.appareilId, repond: recu.le }, vers && { pour: vers }, invite && { invite: vers }, miens.limite && { partiel: true },
      contacts && { recus: Object.fromEntries(contacts.map((c) => [c.appareilId, c.le])) },
      miens.depuis && { liste: Object.fromEntries(doc.evenements.map((e) => [e.id, marque(e)])) });
  }

  const marque = (e) => court(empreinte(R.stable(e)));

  /* L'échange est-il terminé, vu d'ici ? Un téléphone limité n'a jamais les mêmes données que les autres : il a fini quand ses saisies sont confirmées. */
  function fini(doc, meta, recu, maintenant) {
    if (R.droits(doc, meta.personneId, maintenant).limite) return recu.avec === meta.appareilId && !aRendre(doc, meta).length;
    return !recu.partiel && pareils(doc, recu);
  }

  /* Remet la photo que ce téléphone connaît déjà, et note s'il en manque une. */
  function avecPhotos(recu, doc) {
    return Object.assign({}, recu, { enfants: recu.enfants.map((e) => {
      const ici = doc.enfants.find((x) => x.id === e.id);
      if (ici && R.stable(sansPhoto(ici)) === R.stable(sansPhoto(e))) return ici;
      if (!("photoCle" in e)) return e.photo !== undefined ? e : Object.assign(sansPhoto(e), { photo: ici ? ici.photo : null, photoEnAttente: true });
      const n = sansPhoto(e), photo = ici && ici.photo || null;
      if (e.photoCle === null || photo && court(empreinte(photo)) === e.photoCle) return Object.assign(n, { photo: e.photoCle === null ? null : photo });
      return Object.assign(n, { photo, photoEnAttente: true });
    }) });
  }

  const estVide = (doc) => !doc.enfants.length && !doc.evenements.length;
  /* « vide » : ce téléphone n'a encore rien. « autre » : deux suivis nés séparément, il faut demander avant de les réunir. */
  const lien = (doc, recu) => R.memeFamille(doc, recu.doc) ? "famille" : estVide(doc) ? "vide" : "autre";

  /* Ajoute un paquet aux données. Ne modifie rien sur place. Lève une erreur en français si le paquet n'est pas utilisable. */
  function recevoir(doc, meta, recu, version) {
    if (!recu || recu.format !== FORMAT || !recu.doc || !recu.doc.espace || R.COLLECTIONS.some((c) => !Array.isArray(recu.doc[c])) ||
        !recu.resume || typeof recu.resume.depuis !== "string" || !recu.resume.cases || !Array.isArray(recu.distincts)) throw new Error(recu && recu.format > FORMAT ? plusVieux : "Ces données ne sont pas lisibles.");
    if (recu.appareilId === meta.appareilId) throw new Error("Ce code vient de ce téléphone. Scanne celui de l'autre.");
    const versionAilleurs = recu.version !== version;
    let base = doc;
    if (lien(doc, recu) === "vide") {
      /* On rejoint : les fiches vides créées au premier démarrage disparaissent. */
      base = Object.assign({}, doc, { espace: recu.doc.espace, fratries: [], enfants: [], personnes: [], acces: [], soins: [], evenements: [], appareils: doc.appareils.filter((a) => a.id === meta.appareilId) });
    }
    const partis = new Set(supprimes(base)), miens = R.droits(base, meta.personneId, new Date()), siens = base.personnes.some((p) => p.id === recu.personneId) && R.droits(base, recu.personneId, new Date());
    let envoi = recu.doc;
    if (recu.partiel || siens && siens.limite) {
      /* Il vient d'un téléphone qui n'a qu'une partie du suivi : ses saisies comptent, pas ses fiches, et rien de ce qui lui manque. */
      const connus = new Set(base.enfants.map((e) => e.id)), soins = new Set(base.soins.map((s) => s.id));
      envoi = Object.assign({}, envoi, { espace: base.espace, fratries: [], enfants: [], personnes: [], acces: [], appareils: [], evenements: envoi.evenements.filter((e) => connus.has(e.enfantId)),
        soins: envoi.soins.filter((s) => !soins.has(s.id) && (!s.enfantId || connus.has(s.enfantId)) && (s.prevus || []).every((p) => connus.has(p.enfantId))) });
    } else if (miens.limite) {
      /* À l'inverse, la version d'un parent remplace la copie partielle d'ici, même si le nombre de changements est le même. */
      const neuf = {};
      for (const c of ["fratries", "soins", "personnes", "acces"]) {
        const la = new Map(envoi[c].map((o) => [o.id, o]));
        neuf[c] = base[c].map((o) => { const n = la.get(o.id); return n && (!n.suivi || !o.suivi || R.relation(o, n) === "egal") ? n : o; });
      }
      base = Object.assign({}, base, neuf);
    }
    let d = avecPhotos(envoi, base);
    d = Object.assign({}, d, { enfants: d.enfants.filter((e) => !partis.has(e.id)), evenements: d.evenements.filter((e) => !partis.has(e.enfantId)),
      soins: d.soins.filter((s) => !partis.has(s.enfantId)).map((s) => (s.prevus || []).some((p) => partis.has(p.enfantId)) ? Object.assign({}, s, { prevus: s.prevus.filter((p) => !partis.has(p.enfantId)) }) : s) });
    let r, erreur;
    try { r = R.fusionner(base, d); erreur = R.erreurDocument(r.doc); } catch (e) { console.error(e); erreur = "Ces données ne sont pas lisibles."; }
    if (erreur) throw new Error(versionAilleurs ? plusVieux : erreur.replace("Ce fichier n'est pas une sauvegarde valable de l'app.", "Ces données ne sont pas lisibles."));
    const la = new Set(supprimes(envoi));
    return Object.assign(r, { supprimesAilleurs: r.doc.enfants.filter((e) => la.has(e.id)) });
  }
  const plusVieux = "Les deux téléphones n'ont pas la même version de l'app. Mets-les à jour tous les deux dans les réglages, puis recommence. Rien n'a été modifié.";

  /* ---------- Ce que l'app demande, sans décider seule ---------- */

  const MIN = 60000;
  const DELAIS = { biberon: 30, allaitement: 30, medicament: 30, soin: 30, sommeil: 30, bain: 30 };
  const cleDe = (a, b) => [a.id, b.id].sort().join(">");
  /* Deux saisies de téléphones différents qui parlent peut-être de la même chose. */
  function doublons(avant, doc, nouveaux, distincts) {
    const connus = new Set(avant.evenements.map((e) => e.id)), arrives = new Set(nouveaux), deja = new Set(distincts), pris = new Set();
    const vivants = R.vivants(doc.evenements), ici = vivants.filter((e) => connus.has(e.id)), r = [];
    const semblables = (a, b) => {
      if (a.enfantId !== b.enfantId || a.type !== b.type || a.suivi.appareilId === b.suivi.appareilId || deja.has(cleDe(a, b))) return false;
      if ((a.type === "medicament" || a.type === "soin") && R.cleNom(a.details.nom) !== R.cleNom(b.details.nom)) return false;
      if (["loisir", "humeur", "etape", "hygiene"].includes(a.type) && !R.logosDe(a).some((l) => R.logosDe(b).includes(l))) return false;
      return Math.abs(Date.parse(a.debut) - Date.parse(b.debut)) <= (DELAIS[a.type] || 15) * MIN;
    };
    for (const n of vivants.filter((e) => arrives.has(e.id)).sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut))) {
      const proche = ici.filter((e) => !pris.has(e.id) && semblables(n, e)).sort((a, b) => Math.abs(Date.parse(a.debut) - Date.parse(n.debut)) - Math.abs(Date.parse(b.debut) - Date.parse(n.debut)))[0];
      if (proche) { pris.add(proche.id); r.push([proche, n]); }
    }
    return r;
  }
  /* Deux fiches au même nom, que personne n'a encore déclarées différentes. Deux dates de naissance différentes : deux enfants. */
  function memesFiches(doc, collection, distincts) {
    const deja = new Set(distincts), nom = (o) => R.cleNom(o.prenom || o.nom), r = [];
    const liste = doc[collection].filter((o) => !o.suivi.supprimeLe && !(collection === "personnes" && /^responsable \d+$/.test(nom(o))));
    liste.forEach((a, i) => liste.slice(i + 1).forEach((b) => {
      if (nom(a) === nom(b) && !deja.has(cleDe(a, b)) && !(a.dateNaissance && b.dateNaissance && a.dateNaissance !== b.dateNaissance)) r.push([a, b]);
    }));
    return r;
  }
  /* Un paquet affiché dans le futur : les heures des téléphones diffèrent, et les saisies aussi. En minutes, ou 0. */
  function decalage(recu, maintenant) {
    const ms = Date.parse(recu.le) - +maintenant;
    return ms > 2 * MIN ? Math.round(ms / MIN) : ms < -20 * MIN ? Math.round(ms / MIN) : 0;
  }

  /* ---------- Compression et découpage en QR codes ---------- */

  const compressible = () => typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  async function passer(octets, flux, max) {
    const ecrit = new Blob([octets]).stream().pipeThrough(flux).getReader(), morceaux = [];
    let total = 0;
    for (;;) {
      const { done, value } = await ecrit.read();
      if (done) break;
      total += value.length;
      if (total > max) { ecrit.cancel().catch(() => {}); throw new Error("Trop de données."); }
      morceaux.push(value);
    }
    const r = new Uint8Array(total);
    let i = 0;
    for (const m of morceaux) { r.set(m, i); i += m.length; }
    return r;
  }
  const serrer = (objet) => passer(new TextEncoder().encode(JSON.stringify(objet)), new CompressionStream("deflate-raw"), Infinity);
  const ouvrir = async (octets) => JSON.parse(new TextDecoder().decode(await passer(octets, new DecompressionStream("deflate-raw"), 50e6)));

  /* Base 45 (RFC 9285) : le mode de texte le plus dense d'un QR code. */
  const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
  function versTexte(octets) {
    let s = "";
    for (let i = 0; i < octets.length; i += 2) {
      let n = i + 1 < octets.length ? octets[i] * 256 + octets[i + 1] : octets[i];
      for (let k = i + 1 < octets.length ? 3 : 2; k > 0; k--) { s += ALPHABET[n % 45]; n = Math.floor(n / 45); }
    }
    return s;
  }
  function versOctets(texte) {
    const r = [];
    for (let i = 0; i < texte.length; i += 3) {
      const c = [...texte.slice(i, i + 3)].map((x) => ALPHABET.indexOf(x));
      const n = c.reduce((t, x, k) => t + x * 45 ** k, 0);
      if (c.includes(-1) || c.length === 1 || n > (c.length === 3 ? 65535 : 255)) throw new Error("Code illisible.");
      if (c.length === 3) r.push(n >> 8, n & 255); else r.push(n);
    }
    return Uint8Array.from(r);
  }

  const PAR_CODE = 480;
  const empreinteOctets = (o) => { let h = 0x811c9dc5; for (const x of o) h = Math.imul(h ^ x, 0x01000193); return court(h >>> 0).toUpperCase(); };
  /* « BT1:empreinte:numéro:nombre: » puis les données. L'empreinte relie les codes d'une même suite et vérifie le tout. */
  function cadres(octets) {
    const n = Math.max(1, Math.ceil(octets.length / PAR_CODE)), id = empreinteOctets(octets);
    return Array.from({ length: n }, (_, i) => "BT1:" + id + ":" + i + ":" + n + ":" + versTexte(octets.subarray(i * PAR_CODE, (i + 1) * PAR_CODE)));
  }
  /* Réunit les codes lus, dans n'importe quel ordre. « ajouter » renvoie null si ce n'est pas un code de l'app. */
  function lecteur() {
    let suite = null;
    return {
      ajouter(texte) {
        const m = /^BT1:([0-9A-Z]{1,7}):(\d{1,4}):(\d{1,4}):([^]*)$/.exec(texte);
        if (!m || +m[2] >= +m[3]) return null;
        if (!suite || suite.id !== m[1] || suite.total !== +m[3]) suite = { id: m[1], total: +m[3], lus: new Map() };
        if (!suite.lus.has(+m[2])) { try { suite.lus.set(+m[2], versOctets(m[4])); } catch (e) { return null; } }
        return { lus: suite.lus.size, total: suite.total, fini: suite.lus.size === suite.total };
      },
      octets() {
        const l = Array.from({ length: suite.total }, (_, i) => suite.lus.get(i));
        const r = new Uint8Array(l.reduce((t, x) => t + x.length, 0));
        let i = 0;
        for (const x of l) { r.set(x, i); i += x.length; }
        if (empreinteOctets(r) !== suite.id) { suite = null; throw new Error("La lecture a échoué. Recommence."); }
        return r;
      }
    };
  }

  /* ---------- Fichier chiffré ---------- */

  /* Chaque famille a un secret, créé sur le téléphone d'un responsable permanent et transmis par QR code aux autres permanents.
     Une personne qui n'en est pas une reçoit seulement sa propre clé : elle n'ouvre que les fichiers qui la concernent. */
  const hexa = (o) => Array.from(new Uint8Array(o), (x) => x.toString(16).padStart(2, "0")).join("");
  const octetsDe = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
  const nouveauSecret = () => hexa(crypto.getRandomValues(new Uint8Array(32)));
  async function cleDePersonne(secret, personneId) {
    const k = await crypto.subtle.importKey("raw", octetsDe(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hexa(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("fichier:" + personneId)));
  }
  const APP = "babytracker-nouveautes";
  const enBase64 = (o) => { let t = ""; for (let i = 0; i < o.length; i += 8192) t += String.fromCharCode(...o.subarray(i, i + 8192)); return btoa(t); };
  const deBase64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const attache = (x) => new TextEncoder().encode([APP, x.v, x.espace, x.cle].join("|"));
  /* « personneId » : la personne dont la clé ferme le fichier. En clair, il n'y a que des identifiants tirés au hasard. */
  async function sceller(p, cle, personneId) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), x = { app: APP, v: 1, espace: p.doc.espace.id, cle: personneId };
    const k = await crypto.subtle.importKey("raw", octetsDe(cle), "AES-GCM", false, ["encrypt"]);
    const donnees = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: attache(x) }, k, await serrer(p)));
    return JSON.stringify(Object.assign(x, { iv: enBase64(iv), donnees: enBase64(donnees) }));
  }
  const estScelle = (x) => !!x && x.app === APP;
  /* « trouverCle » : reçoit l'identifiant de la personne, et donne sa clé ou null. */
  async function desceller(x, trouverCle) {
    if (x.v !== 1) throw new Error(plusVieux);
    const cle = await trouverCle(x.cle);
    if (!cle) throw new Error("Ce fichier n'est pas destiné à la personne qui utilise ce téléphone. Rien n'a été modifié.");
    let clair;
    try {
      const k = await crypto.subtle.importKey("raw", octetsDe(cle), "AES-GCM", false, ["decrypt"]);
      clair = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deBase64(x.iv), additionalData: attache(x) }, k, deBase64(x.donnees)));
    } catch (e) { throw new Error("Ce fichier ne s'ouvre pas : il est abîmé, ou les deux téléphones n'ont pas la même clé. Faites un échange par QR code, puis recommencez."); }
    return ouvrir(clair);
  }

  return { FORMAT, nouveauSecret, cleDePersonne, sceller, estScelle, desceller, aRendre, confirme, alleger, fini, resume, pareils, paquet, recevoir, lien, estVide, avecPhotos, doublons, memesFiches, cleDe, decalage, compressible, serrer, ouvrir, versTexte, versOctets, cadres, lecteur };
});
