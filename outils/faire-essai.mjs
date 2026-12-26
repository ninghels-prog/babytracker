// Réunit l'app en un seul fichier à ouvrir par double-clic : node outils/faire-essai.mjs sortie.html
import { readFileSync, writeFileSync } from "node:fs";
const lire = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
let html = lire("index.html")
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`)
  .replace(/<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n/g, "")
  .replace('<link rel="stylesheet" href="style.css">', () => "<style>\n" + lire("style.css") + "</style>")
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => "<script>\n" + lire(f) + "</script>");
writeFileSync(process.argv[2], html);
