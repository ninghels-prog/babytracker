/* Des bruits reconnaissables, calculés par l'appareil : aucun enregistrement, aucun fichier, aucun réseau.
   Chaque son est une liste de valeurs entre -1 et 1. Les nombres ont été réglés à l'essai. */
(function (racine) {
  "use strict";
  const F = 22050, TOUR = 2 * Math.PI;

  /* Un hasard qui se répète : le même son à chaque fois, donc testable. */
  function hasard(graine) {
    let a = graine;
    return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  /* Valeur à l'instant t d'une ligne brisée [[temps, valeur], …]. */
  function ligne(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) if (t < points[i][0]) { const [a, x] = points[i - 1], [b, y] = points[i]; return x + (y - x) * (t - a) / (b - a); }
    return points[points.length - 1][1];
  }
  const vide = (s) => new Float32Array(Math.round(s * F));
  /* Résonateur à deux pôles, comme une bouche ou un tuyau. La fréquence peut changer en route. */
  function resonner(entree, freq, largeur) {
    const s = new Float32Array(entree.length), fixe = typeof freq === "number";
    let y1 = 0, y2 = 0, b = 0, c = 0, a = 0;
    for (let i = 0; i < s.length; i++) {
      if (i % 32 === 0 && (!fixe || !i)) {
        const f = fixe ? freq : ligne(freq, i / F), r = Math.exp(-Math.PI * largeur / F);
        c = -r * r; b = 2 * r * Math.cos(TOUR * f / F); a = 1 - b - c;
      }
      const y = a * entree[i] + b * y1 + c * y2;
      y2 = y1; y1 = y; s[i] = y;
    }
    return s;
  }
  /* Passe-bande simple, pour le souffle et l'eau. */
  function bande(entree, f, q) {
    const s = new Float32Array(entree.length), w = TOUR * f / F, al = Math.sin(w) / (2 * q), n = 1 + al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < s.length; i++) { const x = entree[i], y = (al * x - al * x2 + 2 * Math.cos(w) * y1 - (1 - al) * y2) / n; x2 = x1; x1 = x; y2 = y1; y1 = y; s[i] = y; }
    return s;
  }
  const souffle = (s, h) => { const n = vide(s); for (let i = 0; i < n.length; i++) n[i] = h() * 2 - 1; return n; };
  function meler(...couches) {
    const s = new Float32Array(Math.max(...couches.map(([x]) => x.length)));
    for (const [x, g] of couches) for (let i = 0; i < x.length; i++) s[i] += x[i] * (typeof g === "number" ? g : ligne(g, i / F));
    return s;
  }
  function placer(sortie, son, quand, force) { const d = Math.round(quand * F); for (let i = 0; i < son.length && d + i < sortie.length; i++) sortie[d + i] += son[i] * force; }
  /* Une force entendue proche pour tous, jamais plus de 0,6, et des bords doux pour éviter un claquement. */
  function finir(x) {
    let max = 0, carres = 0, n = 0;
    for (const v of x) max = Math.max(max, Math.abs(v));
    for (const v of x) if (Math.abs(v) > max * 0.02) { carres += v * v; n++; }
    const gain = Math.min(0.6 / (max || 1), 0.12 / (Math.sqrt(carres / (n || 1)) || 1)), bord = Math.round(0.008 * F);
    return x.map((v, i) => v * gain * Math.min(1, i / bord, (x.length - 1 - i) / (bord * 3)));
  }
  /* Des bulles : chacune est une petite note qui monte et s'éteint. C'est ce qui fait entendre de l'eau. */
  function bulles(s, h, { nombre, de, a, tenue, env }) {
    const x = vide(s);
    for (let k = 0; k < nombre * s; k++) {
      const t0 = h() * s, f = de * Math.pow(a / de, h()), tau = tenue * (0.5 + h()), force = (0.2 + h() * h()) * ligne(env, t0), d = Math.round(t0 * F), n = Math.min(x.length - d, Math.round(tau * 5 * F));
      const pas = TOUR * f / F, monte = 0.12 / (tau * F), baisse = Math.exp(-1 / (tau * F));
      let phase = 0, reste = force;
      for (let i = 0; i < n; i++) { phase += pas * (1 + monte * i); x[d + i] += Math.sin(phase) * reste; reste *= baisse; }
    }
    return x;
  }
  /* Une voix : des impulsions, comme les cordes vocales, dans une bouche qui bouge (formants). */
  function voix(s, h, { ton, formants, force, souffle: air = 0.02, tremble = 0.01, eclat = 0.16, vibre = 5.5, large = 0.012 }) {
    const g = vide(s);
    let phase = 0, derive = 0;
    for (let i = 0; i < g.length; i++) {
      const t = i / F;
      derive = derive * 0.999 + (h() - 0.5) * tremble * 0.12;
      phase += ligne(ton, t) * (1 + derive + large * Math.sin(TOUR * vibre * t)) / F;
      if (phase >= 1) phase -= 1;
      const o = phase < 0.4 ? 0.5 * (1 - Math.cos(Math.PI * phase / 0.4)) : phase < 0.4 + eclat ? Math.cos(Math.PI / 2 * (phase - 0.4) / eclat) : 0;
      g[i] = o + (h() - 0.5) * air;
    }
    const d = g.map((v, i) => i ? v - g[i - 1] : 0);
    const f = formants.map(([freq, largeur, gain]) => [resonner(d, freq, largeur), gain]);
    return meler([meler(...f), force]);
  }

  function eau(graine, s, env, p) {
    const h = hasard(graine), b = souffle(s, h), vague = vide(s);
    /* Le jet n'est jamais régulier : sa force change plusieurs fois par seconde. */
    let v = 1, but = 1;
    for (let i = 0; i < vague.length; i++) { if (i % Math.round(F / p.vf) === 0) but = 1 - p.va * h(); v += (but - v) * 0.002; vague[i] = v; }
    const x = meler([bulles(s, h, { nombre: p.n, de: p.de, a: p.a, tenue: p.tenue, env: [[0, 1]] }), 0.6], [bande(b, p.f1, p.q1), p.g1 * 3], [bande(b, p.f2, 0.6), p.g2 * 3]);
    return x.map((y, i) => y * vague[i] * ligne(env, i / F));
  }

  const SONS = {
    caca() {
      const h = hasard(7), s = 0.85, x = vide(s);
      let t = 0.01;
      while (t < s - 0.05) {
        const f = ligne([[0, 105], [0.12, 135], [0.45, 88], [0.62, 72], [0.85, 48]], t) * (0.86 + 0.28 * h()), force = ligne([[0, 0.5], [0.06, 1], [0.5, 0.85], [0.85, 0.35]], t) * (0.65 + 0.35 * h());
        const n = Math.round(F / f * 0.8), d = Math.round(t * F);
        for (let i = 0; i < n && d + i < x.length; i++) x[d + i] += force * Math.exp(-i / (n * 0.22)) * (0.75 + 0.5 * (h() - 0.5)) * (i < 3 ? i / 3 : 1);
        t += 1 / f;
      }
      const m = x.map((v, i) => i ? v - 0.97 * x[i - 1] : 0);
      return meler([resonner(m, 230, 90), 1], [resonner(m, 520, 140), 0.8], [resonner(m, 1050, 260), 0.45], [resonner(m, 2100, 500), 0.2]);
    },
    pipi() {
      const n = 734, de = 375, a = 5650, tenue = 0.012, f1 = 2220, q1 = 0.785, g1 = 0.201, f2 = 6710, g2 = 0.122, va = 0.8, vf = 25.2;
      return eau(11, 1.5, [[0, 0], [0.06, 1], [0.95, 0.85], [1.15, 0.2], [1.5, 0]], { n, de, a, tenue, f1, q1, g1, f2, g2, va, vf });
    },
    bain() {
      const n = 1300, de = 304, a = 3410, tenue = 0.0268, f1 = 899, q1 = 1, g1 = 0.05, f2 = 5360, g2 = 0.554, va = 0.27, vf = 25.7;
      return eau(5, 1.9, [[0, 0], [0.2, 1], [1.5, 1], [1.9, 0]], { n, de, a, tenue, f1, q1, g1, f2, g2, va, vf });
    },
    repas() {
      /* « Miam, miam ! » : bouche fermée (m), glissé (i), bouche ouverte (a), bouche fermée (m). */
      const t = 185, a1 = 992, a2 = 1950, a3 = 3300, g2 = 1.28, g3 = 0.45, i2 = 2700, m2 = 1050, fm = 0.6, ec = 0.118, dm = 0.09, dg = 0.104, da = 0.2, air = 0.08, h = hasard(3);
      const b = dm + dg, c = b + da, e = c + 0.05, s = e + 0.13, x = vide(s * 2 + 0.06);
      const miam = (haut) => voix(s, h, { ton: [[0, t * 0.9 * haut], [b, t * 1.25 * haut], [s, t * 0.85 * haut]], eclat: ec, souffle: air,
        formants: [[[[0, 260], [dm, 270], [dm + 0.02, 310], [b, a1], [c, a1 * 0.95], [e, 280], [s, 260]], 80, 1], [[[0, m2], [dm, m2 * 1.2], [dm + 0.025, i2], [b, a2], [c, a2 * 0.9], [e, m2], [s, m2]], 120, g2], [[[0, 2400], [dm + 0.02, 3300], [b, a3], [c, a3], [e, 2400]], 200, g3]],
        force: [[0, 0], [0.03, fm], [dm, fm], [dm + 0.03, 0.75], [b, 1], [c, 0.9], [e, fm], [s - 0.04, fm * 0.6], [s, 0]] });
      placer(x, miam(1), 0, 0.9); placer(x, miam(1.12), s + 0.05, 1);
      return x;
    },
    rot() {
      const t0 = 100, t1 = 106, t2 = 65.5, tr = 0.72, air = 0.348, a1 = 387, a2 = 1500, a3 = 2780, g2 = 0.462, g3 = 0.11, s = 0.45, ec = 0.04, h = hasard(9);
      return voix(s, h, { ton: [[0, t0], [s * 0.25, t1], [s, t2]], tremble: tr, souffle: air, eclat: ec, formants: [[[[0, a1 * 0.7], [s * 0.25, a1], [s, a1 * 0.65]], 110, 1], [[[0, a2 * 0.85], [s * 0.25, a2], [s, a2 * 0.75]], 150, g2], [a3, 300, g3]], force: [[0, 0], [0.03, 1], [s * 0.6, 0.8], [s, 0]] });
    },
    pleurs() {
      const t = 402, a1 = 1220, a2 = 2550, a3 = 4470, g2 = 0.631, g3 = 0.383, tr = 0.197, air = 0.204, ec = 0.048, vi = 7.76, la = 0.0475, d1 = 0.758, d2 = 0.816, h = hasard(13), x = vide(d1 + d2 + 0.12);
      const ouin = (d, haut) => voix(d, h, { ton: [[0, t * 0.75 * haut], [0.12, t * 1.08 * haut], [d * 0.6, t * haut], [d, t * 0.7 * haut]], tremble: tr, souffle: air, eclat: ec, vibre: vi, large: la,
        formants: [[[[0, a1 * 0.45], [0.12, a1], [d, a1 * 0.8]], 120, 1], [[[0, a2 * 0.65], [0.12, a2], [d, a2 * 0.9]], 160, g2], [a3, 260, g3]], force: [[0, 0], [0.06, 0.8], [0.2, 1], [d * 0.7, 0.8], [d, 0]] });
      placer(x, ouin(d1, 1), 0, 0.9); placer(x, ouin(d2, 1.05), d1 + 0.1, 1);
      return x;
    },
    rires() {
      const t = 375, a1 = 1210, a2 = 1740, a3 = 3950, g2 = 1.85, g3 = 1.93, tr = 0.113, air = 0.216, ec = 0.0667, pas = 0.194, lon = 0.14, so = 0.293, h = hasard(17), creux = Math.max(0.02, pas - lon), x = vide(pas * 6 + 0.1);
      [1, 1.12, 1.18, 1.1, 1, 0.92].forEach((haut, i) => {
        const q = voix(lon, h, { ton: [[0, t * 0.9 * haut], [lon * 0.35, t * 1.1 * haut], [lon, t * 0.8 * haut]], tremble: tr, souffle: air, eclat: ec, formants: [[[[0, a1 * 0.7], [lon * 0.4, a1], [lon, a1 * 0.8]], 130, 1], [a2, 170, g2], [a3, 280, g3]], force: [[0, 0], [lon * 0.15, 0.6], [lon * 0.45, 1], [lon, 0]] });
        placer(x, q, i * pas, 1 - i * 0.1);
        placer(x, meler([bande(souffle(creux, h), a2, 0.7), [[0, 0], [creux / 2, 1], [creux, 0]]]), i * pas + lon, so);
      });
      return x;
    },
    loisir() {
      /* Un hochet qu'on secoue. */
      const f = 3610, q = 3.08, f2 = 6680, coups = 5.56, pas = 0.161, tau = 0.0351, grains = 29.8, corps = 0.248, h = hasard(23), n = Math.round(coups), x = vide(n * pas + 0.15);
      for (let c = 0; c < n; c++) for (let k = 0; k < grains; k++) {
        const g = souffle(tau * 5, h).map((v, i) => v * Math.exp(-i / (tau * 0.3 * F)));
        placer(x, g, c * pas + h() * h() * 0.06, (c % 2 ? 0.6 : 1) * (0.3 + 0.7 * h()));
      }
      return meler([bande(x, f, q), 1], [bande(x, f2, q), 0.7], [bande(x, 1400, 4), corps]);
    },
    couche() {
      /* Le scratch de la couche, puis un froissement. */
      const f = 4620, q = 1.5, dens = 346, tau = 0.0008, dens2 = 67.5, tau2 = 0.0123, grave = 0.238, h = hasard(29), s = 1, x = vide(s);
      const grain = (t, tau, force) => placer(x, souffle(tau * 5, h).map((v, i) => v * Math.exp(-i / (tau * F))), t, force);
      for (const [a, b] of [[0, 0.22], [0.32, 0.54]]) for (let t = a; t < b; t += -Math.log(1 - h()) / dens) grain(t, tau, 0.4 + 0.6 * h());
      for (let t = 0.6; t < 0.92; t += -Math.log(1 - h()) / dens2) grain(t, tau2, 0.15 + 0.35 * h());
      return meler([bande(x, f, q), 1], [bande(x, 900, 0.7), grave]);
    },
    sommeil() {
      /* Boîte à musique : le début de la berceuse de Brahms (1868, domaine public). */
      const x = vide(2.6);
      for (const [t, f] of [[0, 880], [0.3, 880], [0.6, 1047], [1.2, 880], [1.5, 880], [1.8, 1047]]) {
        const n = vide(1.1);
        for (let i = 0; i < n.length; i++) { const u = i / F; n[i] = (Math.sin(TOUR * f * u) * Math.exp(-u / 0.32) + 0.35 * Math.sin(TOUR * f * 2.76 * u) * Math.exp(-u / 0.09) + 0.2 * Math.sin(TOUR * f * 5.4 * u) * Math.exp(-u / 0.03)); }
        placer(x, n, t, 1);
      }
      return x;
    }
  };
  const Bruits = { FREQUENCE: F, NOMS: Object.keys(SONS), fabriquer: (nom) => finir(SONS[nom]()) };
  if (typeof module === "object" && module.exports) module.exports = Bruits; else racine.Bruits = Bruits;
})(typeof self === "object" ? self : globalThis);
