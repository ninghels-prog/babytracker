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

  /* Ce qu'une garde temporaire peut voir : ce qui touche ses heures, et rien d'avant. */
  const visible = (e, droits) => !droits.depuis || Date.parse(e.fin || e.debut) >= Date.parse(droits.depuis) || e.type === "sommeil" && !e.fin && !e.suivi.supprimeLe;
  /* Les saisies faites sur ce téléphone, que personne n'a encore reçues. « rendu » : l'heure du dernier code dont un autre a confirmé la lecture. */
  const aRendre = (doc, meta) => doc.evenements.filter((e) => e.suivi.appareilId === meta.appareilId && !(meta.rendu && Date.parse(e.suivi.modifieLe) <= Date.parse(meta.rendu)));
  const confirme = (meta, recu) => recu.avec === meta.appareilId && !!recu.repond && !(meta.rendu && Date.parse(meta.rendu) >= Date.parse(recu.repond)) ? Object.assign({}, meta, { rendu: recu.repond }) : meta;
  /* Une garde ne conserve que ce qu'elle peut voir, et ce qu'elle doit encore rendre. */
  function alleger(doc, meta, droits) {
    if (!droits.depuis) return doc;
    const dus = new Set(aRendre(doc, meta).map((e) => e.id));
    return Object.assign({}, doc, { evenements: doc.evenements.filter((e) => dus.has(e.id) || visible(e, droits)) });
  }

  /* « recu » : le dernier paquet de l'autre téléphone, ou null au premier code. « invite » : la personne qui va le rejoindre, ou null. */
  function paquet(doc, meta, recu, maintenant, version, distincts, invite) {
    const depuis = R.versIso(+maintenant - DETAIL).slice(0, 10);
    const ignores = ignoresAvec(doc, recu);
    /* Les droits de celui qui lira : une garde ne reçoit que ses heures, et plus rien après la fin. */
    const lecteur = invite || recu && recu.personneId, connu = lecteur && doc.personnes.some((p) => p.id === lecteur);
    const siens = connu ? R.droits(doc, lecteur, maintenant) : null, miens = R.droits(doc, meta.personneId, maintenant);
    let envoyer;
    if (siens && siens.fini) envoyer = () => false;
    else if (siens && siens.depuis) envoyer = (e) => visible(e, siens) && !(recu && recu.liste && recu.liste[e.id] === marque(e));
    else if (miens.depuis) { const dus = new Set(aRendre(doc, meta).map((e) => e.id)); envoyer = (e) => dus.has(e.id); }
    else if (recu) {
      const la = new Set(ecarts(resume(doc, recu.resume.depuis), recu.resume, ignores));
      envoyer = (e) => la.has(caseDe("evenements", e, recu.resume.depuis));
    } else envoyer = (e) => Date.parse(e.suivi.modifieLe) > +maintenant - RECENT;
    const d = Object.assign({}, doc, {
      /* Les photos sont trop lourdes pour un QR code : seule leur empreinte part, pour savoir s'il en manque une. */
      enfants: doc.enfants.map((e) => Object.assign(sansPhoto(e), e.photoEnAttente ? {} : { photoCle: e.photo ? court(empreinte(e.photo)) : null })),
      evenements: doc.evenements.filter((e) => !ignores.has(e.enfantId) && envoyer(e))
    });
    return Object.assign({ format: FORMAT, version, le: R.versIso(maintenant), appareilId: meta.appareilId, personneId: meta.personneId, doc: d, resume: resume(doc, depuis), distincts: distincts || [] },
      recu && recu.le && { avec: recu.appareilId, repond: recu.le }, invite && { invite },
      miens.depuis && { liste: Object.fromEntries(doc.evenements.map((e) => [e.id, marque(e)])) });
  }

  const marque = (e) => court(empreinte(R.stable(e)));

  /* L'échange est-il terminé, vu d'ici ? Une garde n'a jamais les mêmes données que les autres : elle a fini quand ses saisies sont confirmées. */
  function fini(doc, meta, recu, maintenant) {
    if (R.droits(doc, meta.personneId, maintenant).depuis) return recu.avec === meta.appareilId && !aRendre(doc, meta).length;
    return !recu.liste && pareils(doc, recu);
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
    const partis = new Set(supprimes(base));
    let d = avecPhotos(recu.doc, base);
    d = Object.assign({}, d, { enfants: d.enfants.filter((e) => !partis.has(e.id)), evenements: d.evenements.filter((e) => !partis.has(e.enfantId)),
      soins: d.soins.filter((s) => !partis.has(s.enfantId)).map((s) => (s.prevus || []).some((p) => partis.has(p.enfantId)) ? Object.assign({}, s, { prevus: s.prevus.filter((p) => !partis.has(p.enfantId)) }) : s) });
    let r, erreur;
    try { r = R.fusionner(base, d); erreur = R.erreurDocument(r.doc); } catch (e) { console.error(e); erreur = "Ces données ne sont pas lisibles."; }
    if (erreur) throw new Error(versionAilleurs ? plusVieux : erreur.replace("Ce fichier n'est pas une sauvegarde valable de l'app.", "Ces données ne sont pas lisibles."));
    const la = new Set(supprimes(recu.doc));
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

  return { FORMAT, aRendre, confirme, alleger, fini, resume, pareils, paquet, recevoir, lien, estVide, avecPhotos, doublons, memesFiches, cleDe, decalage, compressible, serrer, ouvrir, versTexte, versOctets, cadres, lecteur };
});
