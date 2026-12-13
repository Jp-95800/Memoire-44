# Mémoire 44 — version 3D (usage personnel)

État : v0.9.3 — moteur de base complet, 60 cartes de Commandement, 16 scénarios de base + essai, IA solo, PWA, modèles 3D GLB. Voir ../docs/ETAT.md.

## Sauvegarde et IA solo
La partie est enregistrée automatiquement dans le navigateur après chaque action (une seule partie) ; le menu
propose « Reprendre » ou « Supprimer ». Mode « Solo contre l'IA » : choisir son camp au menu. L'IA est dans
`src/ai/ai.js` (priorités et estimations, sans triche). Adresse de test : `?ai=axis` (l'IA joue les Allemands).

## Cartes de Commandement
`src/engine/cards.js` : les 60 cartes du jeu de base (40 Section + 20 Tactiques), d'après les photos.
Toucher une carte la lit, « Jouer cette carte » la joue. Contre-attaque et Embuscade se jouent en réaction
(l'appareil est alors proposé à l'adversaire en mode 2 joueurs). Précisions retenues là où le texte de la carte
laisse un doute : voir le haut de `src/engine/game.js`. Une main qui ne contient que des cartes de réaction
permet de « passer » son tour en piochant une carte (règle ajoutée pour éviter un blocage).

## Scénarios
`scenarios/index.json` liste les scénarios du menu ; `scenarios/<id>.json` décrit un scénario (terrain,
unités, objectifs de médailles, mains de départ, `briefing`, extensions requises / optionnelles).
Pegasus Bridge a été transcrit depuis la carte du livret : à comparer avec le plateau physique.

## Lancer le jeu

Les modules JavaScript ne fonctionnent pas en ouvrant `index.html` directement : il faut un petit serveur.

    cd memoire44
    python3 -m http.server 8000
    # puis ouvrir http://localhost:8000

Sur Android, le plus simple est de déployer le dossier sur Netlify (glisser-déposer du dossier
sur app.netlify.com/drop, ou `netlify deploy --prod --dir .`).

## Installer comme une application (Android)

Une fois le dossier déployé sur Netlify (adresse en `https://`), ouvrir l'adresse dans Chrome sur le
téléphone, puis menu ⋮ → « Installer l'application » (ou le bouton ⬇ qui apparaît dans le jeu).
L'icône « Mémoire 44 » s'ajoute au téléphone, le jeu s'ouvre en plein écran et fonctionne sans connexion.

**Mettre à jour l'application installée** : après avoir redéployé le dossier sur Netlify, ouvrir
l'application, bouton ⚙ (Paramètres) → « Mettre à jour l'application ». Elle recharge tous les fichiers
depuis le serveur, indique combien ont changé et propose de redémarrer. Ça marche même si le numéro
de version n'a pas changé.
Sans cela, la nouvelle version s'affiche de toute façon au lancement suivant (rafraîchissement
en arrière-plan).

À chaque déploiement : changer le numéro dans `version.js` (seul endroit ; il est affiché sur la page de démarrage et dans les Paramètres, et nomme le cache du service worker).
Scénarios disponibles : les 16 scénarios de base (voir docs/ETAT.md) plus un scénario d'essai.
Règles de scénario prises en charge dans le JSON : `rules.bunkerSide` (seul ce camp occupe les bunkers),
hexagone `cliff: true` (falaise : 2 points depuis la plage ou la mer, blindés interdits), `impassable`, `highHills`, `reconAirstrike`, `noReshuffle`, `instantWin`, `bridgeEntries`, `noInfantryFireAcrossRiver`, `artilleryNoFireOverHills`, `zoneObjectives` (voir docs/MOTEUR_ET_SCENARIOS.md), objectifs `permanent: true`
(médaille définitive), `paradrop`, `drawPerTurn`.

Pour ajouter un scénario : déposer `scenarios/<id>.json` et l'ajouter à `scenarios/index.json` (menu et mode hors ligne s'en occupent).

Au lancement : page de démarrage (scénario, mode, Réglages, version) ; aucune partie ne démarre avant « Jouer ». « Retour au menu principal » est dans ⚙.

Paramètres d'adresse (lancent directement une partie, sans menu) : `?q=low` (qualité économe), `?q=high`, `?hotseat=0` (sans écran de relais),
`?seed=12` (dés et paquet reproductibles), `?s=essai-01` (scénario à charger depuis `scenarios/`).

## Commandes

- PC : glisser = tourner, molette = zoom, clic droit (ou Maj + glisser) = déplacer la vue.
- Android : un doigt = tourner, pincer = zoomer, deux doigts = déplacer ; toucher = sélectionner.
- En portrait, le plateau est tourné d'un quart de tour pour tenir à l'écran (Alliés à gauche).
- La caméra se place du côté du joueur dont c'est le tour : « flanc gauche » / « flanc droit » des cartes
  se comptent toujours depuis son camp (ce qui est la gauche des Alliés est la droite des Allemands).

## Organisation

    src/engine/   moteur de règles pur (aucune dépendance au rendu), testé
    src/render/   scène Three.js (plateau, unités, caméra)
    src/ui/       interface en français (consignes, cartes, journal, passage de relais)
    scenarios/    scénarios en JSON (terrain hexagone par hexagone, unités)
    vendor/       Three.js r160 (embarqué pour fonctionner hors ligne)
    test/         tests du moteur :  npm test   (ou  node --test test/engine.test.js)

## 

- Les 60 cartes de Commandement réelles (le paquet actuel est un paquet d'essai).
- Scénarios réels (Pegasus Bridge en premier), objectifs et médailles de scénario.
- IA solo, animations et habillage, sons, PWA (manifest + service worker), sauvegarde.

## Modèles 3D (v0.8.0)
Les tuiles, unités et obstacles viennent de `assets/glb/` (liste dans `assets/manifest.json`, niveaux `_hi` PC / `_lo` Android). Si un fichier manque, le jeu utilise les formes simples du code. Nouveaux modèles : les ajouter au dossier et à la liste.
