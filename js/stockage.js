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

  racine.Stockage = { stockageLocal };
})(self);
