# BabyTracker Multi, version 0.39.0

Une app pour noter les repas, les couches, le sommeil, les soins et les loisirs de plusieurs bébés
à la fois. Elle est pensée d'abord pour les jumeaux, les triplés et plus.

> **Prototype en développement.** L'app est loin d'être prête à diffuser. Elle peut contenir des
> erreurs et changer sans prévenir. Elle n'a pas encore été essayée sur un vrai téléphone.

*In English: an early prototype for logging the feeds, nappies, sleep and care of several babies at once.
The app is in French, it is not ready for general use, and it gives no medical advice.*

## À savoir avant d'essayer

- **Ce n'est pas un avis médical.** L'app garde la trace de ce que tu notes. Elle ne propose ni dose ni
  diagnostic, et ne vérifie pas les doses. En cas de doute, demande à un professionnel de santé.
- **Tes données restent sur ton appareil.** L'app n'envoie rien sur Internet. L'échange entre deux
  téléphones passe par des QR codes affichés à l'écran.
- **Elles ne sont pas chiffrées,** ni sur l'appareil ni dans le fichier de sauvegarde. Le code de la partie
  admin évite les erreurs, ce n'est pas une vraie sécurité.
- **Les conseils sur les écrans** résument une page de l'UNICEF et une page de l'OMS, citées dans l'app.
  Ces organisations ne sont pas liées à ce projet.

## Essayer

Adresse de test : https://ninghels-prog.github.io/babytracker/

- **iPhone :** ouvre l'adresse dans Safari, touche Partager, puis « Sur l'écran d'accueil ».
- **Android :** ouvre l'adresse dans Chrome, touche le menu ⋮, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».
- **Ordinateur :** l'adresse suffit. Le fichier `babytracker-essai.html` permet aussi d'essayer sans Internet.

Utilise des prénoms et des données inventés. Tes saisies restent sur ton appareil.

## Contact

Un retour ou une idée ? Écris à : ninghels, puis arobase, puis gmail, point, com.
N'envoie ni sauvegarde ni information de santé sur un enfant.

## Licence

Aucune licence n'est accordée pour l'instant : tous droits réservés. Les deux bibliothèques de `js/lib/`
gardent leur propre licence (MIT et Apache 2.0), voir `js/lib/LICENCES.txt`.

## Pour les personnes qui développent

L'app est faite de fichiers simples, sans programme à installer ni étape de fabrication.

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | La page et son apparence |
| `js/regles.js` | Les calculs et les contrôles (quantité bue, total sur 24 h, fusion) |
| `js/echange.js` | L'échange entre deux téléphones : ce qui manque à l'autre, le découpage en QR codes, les doublons à signaler |
| `js/lib/` | Dessiner un QR code (qrcode-generator) et le lire (jsQR) |
| `js/stockage.js` | La couche d'abstraction des données : le seul fichier à remplacer pour passer au cloud |
| `js/app.js` | Les écrans |
| `js/ambiance.js` | Les fonds d'écran dessinés, et le mode clair ou sombre |
| `js/installation.js` | Le message qui propose d'installer l'app |
| `js/miseajour.js` | Le numéro de version, et la mise à jour depuis les réglages |
| `js/verrou.js` | Le code facultatif de la partie admin. Il évite les erreurs, ce n'est pas une vraie sécurité |
| `js/bruits.js` | Les bruits calculés par l'appareil (prout, eau, voix, hochet) |
| `js/sons.js` | Les sons facultatifs après une saisie, et le choix de chacun |
| `js/rappels.js` | Le rappel quand l'app est ouverte, et le fichier `.ics` pour l'agenda du téléphone |
| `babytracker-essai.html` | L'app entière en un seul fichier, créée par `outils/faire-essai.mjs` |
| `sw.js` | Permet d'ouvrir l'app sans réseau |
| `manifest.webmanifest`, `icons/` | Permettent de l'installer sur l'écran d'accueil |

- Tester les règles : `node --test`
- Créer la version d'essai en un seul fichier : `node outils/faire-essai.mjs essai.html`
- À chaque publication, changer `VERSION` dans `sw.js` et dans `js/miseajour.js`, sinon les téléphones gardent l'ancienne version.

Écarts avec le modèle conceptuel : les enfants ont aussi un bloc `suivi`, pour que la
fusion fonctionne sur leurs fiches, et `details` contient `regurgite` pour les repas.
Champs facultatifs depuis 0.2.0 : `quantiteUrine`, `quantiteSelles` et `quantiteTetee` (1 à 5), `lieu`, `endormissement`
et `reveil` pour le sommeil, et la période `endormi`. Les enfants ont un champ `ordre` pour l'affichage. Depuis 0.3.0 : `rot` pour les repas
(`oui`, `non`, ou vide si non noté).
Depuis 0.4.0 : `allaite` sur la fiche d'un enfant (vrai, faux ou vide), `posterieurRougeur` et
`posterieurBoutons` (0 à 5) pour les couches.  Depuis 0.5.0 : `suivi.creeLe`, la date d'enregistrement.
Depuis 0.6.0 (`versionFormat` 2) : types `temperature`, `medicament` et `soin`, collection `soins`
(`genre`, `nom`, `enfantId` vide si pour tous), et `allaite` sur les personnes responsables.
Depuis 0.8.0, un soin de la liste peut avoir `prevus` : une entrée par enfant (`enfantId`, `fois`, `dose`, `unite`).
Depuis 0.10.0, une personne responsable peut avoir `qualite`, un mot libre sans effet sur le fonctionnement ni sur les droits.
Depuis 0.11.0, `acces.role` vaut `admin` ou `edition` (`lecture` est prévu pour le niveau 3), avec un bloc `suivi`.
Depuis 0.12.0 : type `loisir` (`activite`, `nom` si « autre », `minutes`). Le texte sur les écrans vient de deux pages de l'UNICEF et de l'OMS, citées dans `js/app.js` avec leur date de lecture.
Depuis 0.15.0, les parties d'un même repas (tétée et complément, ou deux biberons) partagent `repasId`, dans l'ordre de `rangRepas`.
Depuis 0.16.0 : `seinGauche` et `seinDroit` (la durée reste facultative), `marque` sur un biberon de lait en poudre, et `laitDefaut` sur la fiche d'un enfant.
Les dates de changement de marque sont calculées à partir des biberons notés.
Depuis 0.17.0 : `habitudes` sur la fiche d'un enfant, une liste de `{apres, prevoir}`.
Depuis 0.19.0 : `supprimes` dans `espace`, une liste de `{enfantId, le}` sans prénom, pour demander avant qu'une ancienne sauvegarde ne fasse revenir un enfant supprimé.
Depuis 0.21.0 : `qualiteGauche` et `qualiteDroite` pour une tétée (`difficile`, `moyenne`, `bonne`, ou vide si non noté). `quantiteTetee`, qui valait pour toute la tétée, n'est plus proposé mais reste lisible.
Depuis 0.25.0 : `premierSein` (`gauche`, `droit`, ou vide si non noté) quand les deux seins sont choisis.
Depuis 0.26.0 : `photo` sur la fiche d'un enfant, une image JPEG de 160 pixels de côté écrite dans la fiche (`data:`), ou vide.

Depuis 0.27.0 : événement `humeur`, avec `details.humeur` parmi `joyeux, rit, calme, calin, fatigue, agite, boude, pleure`, un début et une fin. Sans fin, elle est en cours pendant trois heures, puis sa durée reste inconnue.

Depuis 0.28.0 : une habitude peut porter `moment` (`matin, midi, apresmidi, soiree, nuit`), avec ou sans `apres`. `plages` sur la fiche d'un enfant garde les heures changées, par exemple `{"midi": ["10:00", "14:00"]}`. Une plage dont la fin précède le début passe minuit.

Depuis 0.31.0 : événement `visite` (`poids` en grammes, `taille` et `crane` en millimètres, `pointure`, `dents`, `oeilGauche`, `oeilDroit`, `audition`, `vaccins`, `motif`, `prochain`, `maison`) et événement `etape` (`cle`, et `nom` si la clé est `autre`).

Depuis 0.32.0 : `proprete` sur la fiche d'un enfant (`pot`, `jour`, `propre`, ou vide pour les couches) et événement `pot` (`urine`, `selles`, les deux à faux pour un essai).
Depuis 0.34.0 : `bain` parmi les activités de loisir.
Depuis 0.35.0 : événement `hygiene` (`gestes`, une liste parmi `bain, toilette, cheveux, visage, yeux, nez, oreilles, dents, ongles, genitales, nombril, creme`, et `minutes` pour le bain). L'activité `bain` de la 0.34.0 reste lisible. Les thèmes non suivis sont dans `meta.caches`, sur l'appareil.
Depuis 0.36.0, pour l'échange entre téléphones : `suivi.versions` compte les changements de chaque appareil et dit si deux versions sont parallèles ;
`ecartee` garde l'autre version d'une saisie changée des deux côtés ; `espace.reunis` (`de`, `vers`) relie deux fiches du même enfant ou de la même personne ;
`espace.anciens` garde les identifiants des suivis réunis ; `photoEnAttente` signale une photo que les codes n'ont pas transportée.
Une fusion donne le même résultat sur les deux téléphones, quel que soit celui qui commence.
Depuis 0.37.0 : droits types dans `acces` (`role` `admin`, `edition` ou `lecture`, `reglages` pour un responsable permanent, `jusqua` et `depuis` pour une garde).
Depuis 0.38.0 : `plages` peut différer d'un enfant à l'autre, et `meta.habitudes` garde sur l'appareil les habitudes que la personne ne partage pas (`apres`, `prevoir`, `moment`, `enfants`).
Depuis 0.39.0 : `acces.enfantIds` limite une personne à certains enfants (absent ou `null` : tous). Son téléphone n'a alors qu'une partie du suivi : il ne renvoie que ses saisies,
et ce qui lui manque n'est jamais lu comme une suppression. Chaque famille suivie sur un téléphone a sa propre base IndexedDB (`babytracker-multi`, `babytracker-multi-fam-…`) ; `babytracker-familles` en garde la liste.
`meta.secret` (responsables permanents) ou `meta.cle` (les autres) ferme les fichiers de nouveautés, en AES-GCM ; ces clés ne passent que par QR code. `meta.contacts` retient ce que les autres téléphones avaient au dernier échange.
Limite : une personne permanente retirée connaît encore le secret, et pourrait ouvrir un fichier qui arriverait jusqu'à elle.
Un nouveau téléphone rejoint une famille avec une invitation, qui fixe la personne et ses droits. Une garde ne reçoit que ce qui suit `depuis`, et `meta.rendu` retient
ce qu'un autre téléphone a confirmé avoir reçu. Ces droits organisent l'usage, ce n'est pas une protection : les données ne sont pas chiffrées, un retrait n'arrive qu'au
prochain échange, et la fin d'une garde suit l'heure du téléphone.
La personne qui utilise l'appareil, l'ambiance choisie et le code admin sont notés sur l'appareil, pas dans la sauvegarde.
Les fichiers au format 1 sont convertis à la lecture. Les sauvegardes des versions précédentes restent valables.

Limites : la sauvegarde n'est pas chiffrée. Rien ne limite le nombre d'enfants ou d'installations.
