/* La mise à jour de l'app. Tout passe par l'adresse où l'app est publiée : on y lit le numéro de version,
   rien n'y est envoyé. Les données des enfants sont rangées ailleurs (stockage.js) et ne sont pas touchées. */
(function (racine) {
  "use strict";
  /* À changer à chaque publication, avec VERSION dans sw.js : un test vérifie qu'ils sont identiques. */
  const VERSION = "0.36.0";
  const PREFIXE = "babytracker-multi-";
  const CLE = "babytracker-mise-a-jour";
  const DELAI = 45000;
  const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

  /* 0.10.0 vient après 0.9.0 : on compare les nombres, pas le texte. */
  function plusRecente(a, b) {
    const x = a.split(".").map(Number), y = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  }
  const lireVersion = (texte) => { const m = /const VERSION = PREFIXE \+ "(\d+\.\d+\.\d+)"/.exec(texte); return m ? m[1] : null; };

  /* Un fichier ouvert par double-clic n'a pas d'adresse où chercher. */
  const possible = () => racine.location.protocol.startsWith("http") && "serviceWorker" in racine.navigator;

  let nouvelle = null;
  /* Rend la version plus récente, ou null si celle-ci est la dernière. Sans réseau, l'appel échoue. */
  async function chercher() {
    let version = null;
    try {
      const r = await fetch("sw.js?t=" + Date.now(), { cache: "no-store" });
      if (r.ok) version = lireVersion(await r.text());
    } catch (e) { console.warn(e); }
    if (!version) throw new Error("Impossible de vérifier : pas de connexion, ou le site ne répond pas. L'app marche toujours.");
    nouvelle = plusRecente(version, VERSION) ? version : null;
    return nouvelle;
  }

  /* La nouvelle version est d'abord téléchargée en entier. L'ancienne copie n'est effacée qu'ensuite :
     c'est le signe que l'on peut recharger. Si le téléchargement échoue, rien ne change. */
  async function telecharger() {
    const echec = () => new Error("La nouvelle version n'a pas pu être téléchargée. L'app actuelle marche toujours : réessaie dans quelques minutes.");
    const copies = async () => (await racine.caches.keys()).filter((n) => n.startsWith(PREFIXE)).map((n) => n.slice(PREFIXE.length));
    const prete = (c) => c.length === 1 && plusRecente(c[0], VERSION);
    if (prete(await copies())) return;
    const service = await racine.navigator.serviceWorker.getRegistration();
    if (!service) throw echec();
    try { await service.update(); } catch (e) { console.warn(e); throw echec(); }
    for (const fin = Date.now() + DELAI; Date.now() < fin; await attendre(200)) {
      const c = await copies();
      if (prete(c)) return;
      if (!service.installing && !service.waiting && !c.some((v) => plusRecente(v, VERSION))) throw echec();
    }
    throw echec();
  }
  function recharger() {
    try { sessionStorage.setItem(CLE, "1"); } catch (e) { console.warn(e); }
    racine.location.reload();
  }

  racine.MiseAJour = {
    VERSION, plusRecente, lireVersion, possible, chercher, telecharger, recharger,
    nouvelle: () => nouvelle,
    /* Vrai une seule fois, juste après le rechargement. */
    vientDeSeFaire() {
      try { const oui = sessionStorage.getItem(CLE) === "1"; sessionStorage.removeItem(CLE); return oui; } catch (e) { console.warn(e); return false; }
    }
  };
  if (typeof module !== "undefined") module.exports = racine.MiseAJour;
})(typeof self !== "undefined" ? self : globalThis);
