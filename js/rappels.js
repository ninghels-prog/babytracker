/* Les rappels d'habitudes. Une app web fermée ne peut pas sonner sans serveur :
   l'app prévient donc quand elle est ouverte, et prépare un fichier pour l'agenda du téléphone, qui sonne à sa place. */
(function (racine) {
  "use strict";
  const CLE = "babytracker-rappels";
  let actifs = false;
  try { actifs = racine.localStorage.getItem(CLE) === "oui"; } catch (e) { /* hors navigateur, ou stockage refusé */ }

  const deux = (n) => String(n).padStart(2, "0");
  const echapper = (t) => t.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  /* Une ligne dépasse rarement 75 octets, mais la norme demande alors de la couper (RFC 5545, 3.1). */
  function plier(ligne) {
    const morceaux = [];
    let bout = "", octets = 0;
    for (const c of ligne) {
      const n = new TextEncoder().encode(c).length;
      if (octets + n > 73) { morceaux.push(bout); bout = ""; octets = 0; }
      bout += c; octets += n;
    }
    return [...morceaux, bout].join("\r\n ");
  }
  /* « rappels » : [{ cle, titre, heure: "10:00" }]. « jours » : nombre de jours, ou null pour ne pas finir.
     L'heure est écrite sans fuseau : elle reste la même à la maison, en voyage et au changement d'heure. */
  function agenda(rappels, jours, maintenant) {
    const lignes = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BabyTracker Multi//FR", "CALSCALE:GREGORIAN"];
    const cree = new Date(maintenant).toISOString().replace(/[-:]|\.\d+/g, "");
    for (const r of rappels) {
      const [h, m] = r.heure.split(":").map(Number), d = new Date(maintenant);
      if (h * 60 + m <= d.getHours() * 60 + d.getMinutes()) d.setDate(d.getDate() + 1);
      lignes.push("BEGIN:VEVENT", "UID:" + r.cle + "@babytracker-multi", "DTSTAMP:" + cree,
        "DTSTART:" + d.getFullYear() + deux(d.getMonth() + 1) + deux(d.getDate()) + "T" + deux(h) + deux(m) + "00", "DURATION:PT15M",
        "RRULE:FREQ=DAILY" + (jours ? ";COUNT=" + jours : ""), "SUMMARY:" + echapper(r.titre), "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + echapper(r.titre), "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    }
    return [...lignes, "END:VCALENDAR"].map(plier).join("\r\n") + "\r\n";
  }

  const api = {
    agenda, actifs: () => actifs,
    changer(oui) { actifs = oui; try { racine.localStorage.setItem(CLE, oui ? "oui" : "non"); return true; } catch (e) { console.warn(e); return false; } }
  };
  if (typeof module === "object" && module.exports) module.exports = api; else racine.Rappels = api;
})(typeof self === "object" ? self : globalThis);
