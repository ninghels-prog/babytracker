/* Couche d'abstraction des données.
   L'app ne connaît que ces trois fonctions. Pour passer au cloud, il suffit
   d'écrire un autre objet qui offre les mêmes :
     charger()                          -> { doc, meta } ou null
     enregistrer(changements, meta)     changements : [{ collection, objet }]
     remplacer(doc, meta)               efface tout puis écrit ; doc null = tout effacer */
(function (racine) {
  "use strict";
  const { COLLECTIONS } = racine.Regles;

  function stockageLocal(nomBase) {
    let ouverture = null;
    function ouvrir() {
      if (!ouverture) {
        ouverture = new Promise((ok, ko) => {
          const r = indexedDB.open(nomBase, 1);
          r.onupgradeneeded = () => {
            r.result.createObjectStore("objets");
            r.result.createObjectStore("general");
          };
          r.onsuccess = () => {
            const b = r.result;
            b.onclose = () => { ouverture = null; };
            b.onversionchange = () => { b.close(); ouverture = null; };
            ok(b);
          };
          r.onerror = () => { ouverture = null; ko(r.error); };
        });
      }
      return ouverture;
    }
    async function ecrire(action) {
      const base = await ouvrir();
      return new Promise((ok, ko) => {
        const t = base.transaction(["objets", "general"], "readwrite");
        t.oncomplete = () => ok();
        t.onabort = t.onerror = () => ko(t.error);
        action(t.objectStore("objets"), t.objectStore("general"));
      });
    }
    const cle = (collection, id) => collection + "/" + id;

    return {
      async charger() {
        const base = await ouvrir();
        return new Promise((ok, ko) => {
          const t = base.transaction(["objets", "general"], "readonly");
          const objets = t.objectStore("objets").getAll();
          const entete = t.objectStore("general").get("entete");
          const meta = t.objectStore("general").get("meta");
          t.onabort = t.onerror = () => ko(t.error);
          t.oncomplete = () => {
            if (!entete.result) return ok(null);
            const doc = Object.assign({}, entete.result);
            for (const c of COLLECTIONS) doc[c] = [];
            for (const o of objets.result) doc[o.collection].push(o.objet);
            ok({ doc, meta: meta.result });
          };
        });
      },
      enregistrer(changements, meta) {
        return ecrire((objets, general) => {
          for (const c of changements) objets.put(c, cle(c.collection, c.objet.id));
          if (meta) general.put(meta, "meta");
        });
      },
      remplacer(doc, meta) {
        return ecrire((objets, general) => {
          objets.clear();
          general.clear();
          if (!doc) return;
          general.put({ versionFormat: doc.versionFormat, espace: doc.espace }, "entete");
          general.put(meta, "meta");
          for (const c of COLLECTIONS) for (const o of doc[c]) objets.put({ collection: c, objet: o }, cle(c, o.id));
        });
      }
    };
  }

  /* Une base par famille : rien n'est commun entre deux familles suivies sur le même téléphone.
     Le registre retient seulement la liste des bases et celle qui est affichée. */
  const BASE = "babytracker-multi", registre = stockageLocal("babytracker-familles");
  async function lireFamilles() {
    const r = await registre.charger().catch(() => null), sues = r && r.meta && Array.isArray(r.meta.bases) ? r.meta.bases : [];
    /* Un registre perdu ne doit pas cacher une famille : on retrouve aussi les bases présentes. */
    let presentes = [];
    try { presentes = (await indexedDB.databases()).map((b) => b.name).filter((n) => n === BASE || n.startsWith(BASE + "-")); } catch (e) { /* facultatif */ }
    const bases = [...new Set([...sues, ...presentes])];
    return { bases: bases.length ? bases : [BASE], courante: r && r.meta && r.meta.courante };
  }
  const ecrireFamilles = (bases, courante) => registre.remplacer({ versionFormat: 1, espace: null, ...Object.fromEntries(COLLECTIONS.map((c) => [c, []])) }, { bases, courante });
  function supprimerBase(nom) { return new Promise((ok) => { const r = indexedDB.deleteDatabase(nom); r.onsuccess = r.onerror = r.onblocked = () => ok(); }); }

  racine.Stockage = { stockageLocal, BASE, lireFamilles, ecrireFamilles, supprimerBase };
})(self);
