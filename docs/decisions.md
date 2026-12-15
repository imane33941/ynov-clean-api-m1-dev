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

## Après le débrief

_À compléter._
