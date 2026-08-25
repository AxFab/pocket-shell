# Spec — `pocket-shell`

REPL interactif pour explorer une base **pocket-db** sans écrire de code, dans l'esprit de `mongosh` mais sans serveur.

---

## 1. Objectif

- Réduire la friction d'essai de `pocket-db` : `npx pocket-shell ./data.pdb` → exploration immédiate.
- Fournir un outil de debug/inspection pour les utilisateurs existants (voir le contenu d'un `.pdb` sans écrire de script).
- Produire un artefact de démo (GIF/asciinema) pour la marketing (Show HN v2, r/node, r/electronjs).

**Non-objectif** : ce n'est pas un client d'administration, ni un outil multi-utilisateur, ni un sandbox sécurisé — pocket-db est mono-processus, mono-fichier, et `pocket-shell` hérite de cette philosophie.

---

## 2. Distribution

- **Package npm séparé** : `@axfab/pocket-shell`, dépendant de `@axfab/pocket-db` (dépendance normale, pas peer — le package doit fonctionner directement via `npx` sans install préalable).
- **Bin** : `pocket-shell`
- **Usage** :
  ```
  npx @axfab/pocket-shell ./data.pdb
  ```
- Pas de version globale à installer pour l'usage démo — c'est le point de vente principal (friction zéro).

### Pourquoi un package séparé plutôt qu'un `bin` dans `pocket-db` ?
- Garde `pocket-db` strictement zéro-dépendance et minimal (conforme à sa philosophie actuelle).
- Permet un cycle de release indépendant (le shell peut itérer plus vite/plus librement que le moteur de stockage).
- Un package séparé nommé explicitement sert aussi de deuxième point d'entrée SEO/découverte sur npm.

---

## 3. Syntaxe : REPL JavaScript réel

Choix tranché : **pas de langage de commande custom**. Le REPL est un vrai `repl` Node avec `db` injecté dans le contexte, comme mongosh.

```
> db.users.find({ role: "admin" })
[ { _id: '...', name: 'Ada', role: 'admin' } ]

> db.users.insertOne({ name: "Bob" })
{ insertedId: '...' }
```

### Ergonomie mongo-like via Proxy

L'API pocket-db expose `db.collection("users")`. Pour offrir le raccourci `db.users` (comme mongosh), le contexte REPL enveloppe l'objet `db` réel dans un `Proxy` :

```js
const dbProxy = new Proxy(realDb, {
  get(target, prop) {
    if (prop in target) return target[prop];
    return target.collection(String(prop));
  }
});
```

Pas de dépendance externe nécessaire — c'est juste du JS natif, cohérent avec la philosophie zéro-dépendance.

### Risque accepté

Un vrai REPL JS = eval arbitraire de code (comme le REPL Node standard). C'est un outil local, mono-utilisateur, pas de risque serveur. À documenter explicitement dans le README comme un choix assumé, pas un oubli.

---

## 4. Scope — MVP (Lot 1 uniquement)

Tout le reste est différé (voir §5 et §6). Le MVP doit rester volontairement petit.

### 4.1 Commandes/fonctions disponibles
- Ouverture du fichier passé en argument CLI (`pocket-shell ./data.pdb`)
- `db.<collection>.insertOne / insertMany`
- `db.<collection>.findOne / find` (avec `.toArray()`, `.sort()`, `.limit()`, `.skip()` — hérités tels quels de pocket-db, rien à réimplémenter)
- `db.<collection>.updateOne / updateMany`
- `db.<collection>.deleteOne / deleteMany`
- `db.getCollections()`
- `.help` — liste les commandes REPL spéciales disponibles
- `.exit` — ferme proprement la db (`db.close()`) puis quitte

### 4.2 Pretty-print
- Override du writer par défaut du REPL Node pour :
  - Formater les résultats de `find(...).toArray()` en tableau lisible (`console.table` ou équivalent maison)
  - Indenter et coloriser le JSON en sortie (utiliser `util.inspect(..., { colors: true, depth: null })` — natif Node, pas de `chalk`)
- Tronquer l'affichage des chaînes très longues au-delà d'un seuil raisonnable (éviter de noyer le terminal)

### 4.3 Historique
- Persistance de l'historique de commandes entre sessions via `replServer.setupHistory('~/.pocket_shell_history', cb)` (API native du module `repl`)

### 4.4 Comportement fichier absent
- **Point à vérifier avant de coder** : `pocketDb(path)` crée-t-il un fichier s'il n'existe pas, ou lève-t-il une erreur ? Le comportement du shell doit s'aligner sur celui de la lib — à défaut, décider explicitement (proposition : créer un fichier vide avec confirmation, comme le fait `sqlite3 nouveau.db`).

---

## 5. Lot 2 (différé) — Gestion avancée

- `db.<collection>.createIndex / dropIndex / getIndexes`
- `db.compact()`
- `db.<collection>.drop()`
- Affichage du statut de la db (taille fichier, nb de records vivants/morts, format de sérialisation) — utile pour un `db.stats()` inspiré de mongosh

---

## 6. Lot 3 (différé) — Import/Export

- `pocket-shell import ./data.pdb ./seed.json` — charge un tableau de documents JSON dans une collection
- `pocket-shell export ./data.pdb --collection users > users.json`
- Cas d'usage : seed de données pour démo, migration depuis/vers d'autres stores (bon point d'accroche pour l'audience NeDB-orphelins, qui a justement besoin de migrer)

---

## 7. Points d'attention transverses

- **Fermeture propre** : intercepter `SIGINT`/`SIGTERM` et `.exit` pour toujours appeler `db.close()` — éviter un fichier `.lock` orphelin après un Ctrl+C brutal (pocket-db gère déjà la détection de lock périmé via PID, mais autant fermer proprement quand c'est possible).
- **Erreurs affichées proprement** : les erreurs de query/update mal formées doivent remonter avec un message clair dans le REPL, pas une stack trace brute — sinon l'expérience "outil simple" est cassée dès la première faute de frappe.
- **Pas de multi-fichier / pas de `use <db>`** : contrairement à mongosh (multi-bases sur un même serveur), pocket-db est mono-fichier — un seul `db` par session, pas de commande de changement de contexte. Simplicité assumée.
- **Testabilité** : prévoir un mode non-interactif minimal (`pocket-shell ./data.pdb --eval "db.users.find()"`) dès le MVP si possible — utile pour scripts CI et pour générer les captures de démo de façon reproductible (évite de rejouer une session interactive à la main pour chaque GIF).
- **Nommage** : vérifier la dispo du nom `pocket-shell` sur npm avant de figer le `package.json`.

---

## 8. Valeur marketing (rappel)

- Support direct pour le storyboard GIF de démo déjà prévu.
- Argument différenciant face à SQLite/NeDB/lowdb : zéro serveur à lancer, contrairement à `mongosh` qui nécessite un `mongod` actif.
- Bon sujet secondaire pour l'article "build story" (pourquoi c'est possible ici et pas avec un vrai moteur serveur).
