/* L'installation de l'app sur l'écran d'accueil.
   Android et ordinateur : le navigateur peut fournir un vrai bouton. iPhone et iPad : seulement des étapes à suivre.
   Sur iPhone et iPad, l'app installée a ses propres données, séparées de Safari (bugs.webkit.org, 181849).
   Avec Chrome sur Android, elles sont communes (web.dev, WebAPKs on Android). */
(function (racine) {
  "use strict";
  const CLE = "babytracker-installation";
  const nav = racine.navigator;
  const pomme = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const appareil = pomme ? "iphone" : /Android/.test(nav.userAgent) ? "android" : "ordinateur";
  let demande = null, faite = false, prevenir = () => {};
  let reportee = false;
  try { reportee = localStorage.getItem(CLE) === "plus-tard"; } catch (e) { console.warn(e); }

  const ouverteEnApp = () => nav.standalone === true || matchMedia("(display-mode: standalone)").matches;
  /* Un fichier ouvert par double-clic ne peut pas s'installer. */
  const utile = () => location.protocol.startsWith("http") && !ouverteEnApp() && !faite;

  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); demande = e; prevenir(); });
  addEventListener("appinstalled", () => { faite = true; demande = null; prevenir(true); });

  racine.Installation = {
    appareil, ouverteEnApp, utile,
    aProposer: () => utile() && !reportee,
    direct: () => !!demande,
    surChangement: (f) => { prevenir = f; },
    /* Le navigateur n'accepte la demande qu'une fois, juste après un appui. */
    async demander() {
      const d = demande;
      demande = null;
      await d.prompt();
      return (await d.userChoice).outcome === "accepted";
    },
    reporter() {
      reportee = true;
      try { localStorage.setItem(CLE, "plus-tard"); } catch (e) { console.warn(e); }
    }
  };
})(self);
