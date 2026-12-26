/* Le code facultatif de la partie admin.
   Il évite les changements par erreur ou par curiosité. Ce n'est pas une vraie sécurité :
   les données ne sont pas chiffrées, et quelqu'un qui s'y connaît peut les lire sur l'appareil.
   Le code n'est jamais gardé tel quel, au cas où il servirait aussi ailleurs. Il reste sur
   l'appareil, hors de la sauvegarde : { sel, empreinte, essais, bloqueJusqua, retraitDemandeLe }. */
(function (racine) {
  "use strict";
  const MINUTE = 60000, ESSAIS = 5, DELAI_RETRAIT = 24 * 60 * MINUTE;
  const texte = (octets) => Array.from(new Uint8Array(octets), (o) => o.toString(16).padStart(2, "0")).join("");
  const possible = () => !!(racine.crypto && racine.crypto.subtle);
  const formeValable = (code) => /^\d{4,8}$/.test(code);

  async function empreinte(code, sel) {
    const c = racine.crypto.subtle, enc = new TextEncoder();
    const cle = await c.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveBits"]);
    return texte(await c.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sel), iterations: 200000 }, cle, 256));
  }
  async function creer(code) {
    const sel = texte(racine.crypto.getRandomValues(new Uint8Array(16)));
    return { sel, empreinte: await empreinte(code, sel), essais: 0, bloqueJusqua: 0, retraitDemandeLe: null };
  }
  /* Date à laquelle un code oublié sera retiré, ou null si personne ne l'a demandé. */
  const retraitLe = (v) => v && v.retraitDemandeLe ? v.retraitDemandeLe + DELAI_RETRAIT : null;
  /* Le code en vigueur, ou null s'il n'y en a pas ou plus. */
  const actif = (v, maintenant) => v && !(v.retraitDemandeLe && +maintenant >= retraitLe(v)) ? v : null;
  const attente = (v, maintenant) => Math.max(0, v.bloqueJusqua - maintenant);

  /* Renvoie { juste, verrou } : le nouvel état est à enregistrer dans les deux cas. */
  async function essayer(v, code, maintenant) {
    if (await empreinte(code, v.sel) === v.empreinte) return { juste: true, verrou: Object.assign({}, v, { essais: 0, bloqueJusqua: 0, retraitDemandeLe: null }) };
    const essais = v.essais + 1;
    return { juste: false, verrou: Object.assign({}, v, { essais, bloqueJusqua: essais % ESSAIS === 0 ? +maintenant + MINUTE : 0 }) };
  }

  const api = { possible, formeValable, creer, essayer, actif, attente, retraitLe };
  if (typeof module === "object" && module.exports) module.exports = api; else racine.Verrou = api;
})(typeof self === "object" ? self : globalThis);
