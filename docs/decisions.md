# Décisions – séance 2

## Choix n°1 : empêcher la survente avec un verrou par événement, en mémoire

**Ce qu'on a fait** : `reserve` et `cancel` passent par un `ExclusiveRunner` (port défini dans `application/ports.ts`).
Pour un même `eventId`, « compter les places confirmées puis enregistrer » s'exécute sans entrelacement
(file de promesses dans `infrastructure/in-memory-exclusive-runner.ts`). Deux événements différents ne s'attendent pas.

**Pourquoi on n'est pas sûrs** : ce verrou ne vit que dans **un** processus Node. Avec deux instances du service
derrière un répartiteur, ou une base partagée, il ne protège plus rien.

**Palier Expert** : le test `booking-core.test.ts › Expert` remplace le stockage par un dépôt qui rend la main avant
de compter et avant d'enregistrer : la protection tient, parce que tout ce qui est `await` dans la section critique
reste à l'intérieur du verrou. Sans le verrou, ce test et le banc échouent (vérifié). Avec une vraie base, il faudra
déplacer la garantie dans la base (transaction + `SELECT … FOR UPDATE` sur l'événement, ou compteur de places
avec `UPDATE … WHERE remaining >= :q`) : le port reste, son implémentation change.

## Choix n°2 : relire l'événement au moment d'annuler

**Ce qu'on a fait** : `cancel` redemande l'événement au catalogue pour connaître son début (règle des 24 h).
S'il a disparu du catalogue, on lève `event-not-found`.

**Pourquoi on n'est pas sûrs** : on aurait pu garder la date de début dans la réservation au moment de réserver.
Relire suit un éventuel report de l'événement, mais rend l'annulation dépendante du catalogue, et le contrat ne dit
pas quoi faire si l'événement n'existe plus. À poser à la PO (« venez me voir avant de coder »).

## Règle 13 : jusqu'à 4 réservations en une fois

**La demande** : le client veut pouvoir faire plusieurs réservations en une seule demande. Réponses obtenues avant
de coder : les réservations peuvent porter sur **plusieurs événements**, le lot compte **de 1 à 4** réservations,
et c'est **tout ou rien**.

**Ce qu'on a fait** :
- `domain/booking.ts` : `MAX_BOOKINGS_PER_BATCH = 4` et `assertValidBatchSize`. Un lot vide, de plus de 4, ou qui
  n'est pas une liste est refusé avec le nouveau code `invalid-batch-size`.
- `application/booking-use-cases.ts` : `reserveMany`. Chaque réservation suit les règles 1 à 6. On vérifie tout le
  lot avant d'enregistrer quoi que ce soit : si une seule est refusée, aucune n'est enregistrée et on renvoie
  l'erreur de la règle violée.
- Deux réservations du même lot sur le même événement **se comptent ensemble** face à la capacité.
- Le lot verrouille **tous** ses événements, **toujours dans le même ordre** (tri des identifiants). Sans cet ordre,
  deux lots `[A, B]` et `[B, A]` simultanés s'attendraient l'un l'autre sans fin : le test de concurrence le montre
  (il bloque si on retire le tri).
- `facade.ts` : méthode `reserveMany` et code `invalid-batch-size` ajoutés.

**Pourquoi on n'est pas sûrs** : le contrat dit de ne pas modifier les types de la façade. L'ajout ne casse rien
(le banc passe toujours), mais il faudra le faire valider. Avec une vraie base, le « tout ou rien » devra devenir
une transaction, et le verrouillage dans un ordre fixe restera nécessaire (`SELECT … FOR UPDATE … ORDER BY id`).

**Chiffres** : 5 fichiers de code et de tests modifiés ou créés, 11 tests ajoutés (`test/reserve-many.test.ts`).

## Après le débrief

_À compléter._
