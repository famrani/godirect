# GoDirect P0 — environnement de test

Base utilisée avec GoDirect-performance-application.patch et GoDirect-performance-cautions.patch. Ne pas les réappliquer si déjà installés. Conserver le commit et l’image Docker précédents. Ne jamais sélectionner la base à partir du seul nom de domaine.

## 1. Contrôle local depuis boatify

Avec Node 24 et Python 3, après application du patch, lancer les tests simulés puis la compilation serveur habituelle. Les tests ne contactent ni Firebase ni Stripe.

```sh
node server/scripts/gd-p0-test.cjs
```

## 2. Avant de mettre en service les nouvelles requêtes

Dans la console Firebase, vérifier le projet et l’instance Realtime Database réellement utilisés par le serveur de test. Copier les règles actuelles de l’onglet Rules dans un fichier JSON strict (sans commentaires). Garder la version originale. Le script s’arrête sur les clés dupliquées et ne remplace aucun fichier.

```sh
python3 server/scripts/gd-indexes.py ~/Downloads/rules-test.json ~/Downloads/rules-test-p0.json
diff -u ~/Downloads/rules-test.json ~/Downloads/rules-test-p0.json
```

Vérifier que seuls les index et la mise en forme changent. Publier le JSON fusionné dans Rules de la même instance après vérification des droits. Attendre la fin de l’indexation. Aucun export des données, aucune migration de réservation. Les index seuls ne remplacent pas une requête ciblée.

## 3. Déploiement test

Déployer l’image construite avec ce code selon la procédure habituelle. Dans /opt/godirect-test/.env, utiliser deux lignes distinctes.

```env
GD_API_TIMINGS=true
GD_PUBLIC_CATALOG=true
```

Si le service ne charge pas déjà .env avec env_file, fusionner ces clés dans son bloc environment existant, syntaxe dictionnaire.

```yaml
environment:
  GD_API_TIMINGS: "${GD_API_TIMINGS:-false}"
  GD_PUBLIC_CATALOG: "${GD_PUBLIC_CATALOG:-false}"
```

Depuis /opt/godirect-test, vérifier le nom du service avec docker compose config --services. Remplacer godirect si besoin. Recréer après installation de la nouvelle image.

```sh
docker compose up -d --force-recreate --no-deps godirect
docker compose exec -T godirect printenv GD_API_TIMINGS GD_PUBLIC_CATALOG
docker compose logs --since 10m godirect | grep -F '[GoDirect timing]'
```

## 4. Recette et retour arrière

Comparer sur les mêmes données, avant et après, les temps API médians et au 95e percentile. Distinguer premier accès et suivants. Tester accueil public, filtres avec dates et sans dates, propriétaire, locataire, délégation puis révocation, messagerie et calendrier. Vérifier la disparition d’une annonce suspendue ou dépubliée. Surveiller les octets RTDB, les avertissements d’index, la mémoire du conteneur et les erreurs HTTP.

Le catalogue est une projection en mémoire par processus alimentée par cinq abonnements Firebase aux biens publiés. Le SDK conserve aussi les données sources de ces requêtes. En cas de chargement incomplet, déconnexion ou recherche datée, retour à la lecture classique. Le catalogue ne stocke aucune décision de visibilité. Les transactions multi-branches, certaines lectures de messagerie, les anciennes réservations invité et la recherche des préfixes historiques restent des pistes à mesurer.

Pour couper le catalogue, passer GD_PUBLIC_CATALOG à false et recréer le service. Pour annuler toutes les modifications, redéployer l’image précédente, retirer les deux variables si nécessaire et recréer le service. Les index sont compatibles avec les anciennes requêtes. Pour les retirer, supprimer uniquement les ajouts du diff, en conservant les éventuelles modifications ultérieures des règles.
