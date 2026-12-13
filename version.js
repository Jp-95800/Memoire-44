// Numéro de version de l'application : SEUL endroit à modifier à chaque déploiement.
// Il est affiché sur la page de démarrage et dans les Paramètres, et il sert de nom de cache
// au service worker (sw.js) : un nouveau numéro force le téléphone à renouveler ses fichiers.
// (fichier « classique » et non module : il est lu à la fois par la page et par sw.js)
self.APP_VERSION = '0.15.0';
