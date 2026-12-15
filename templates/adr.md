# ADR 001 – Trois services, la capacité gérée par Réservation seul

## Statut

Proposé — 2026-12-15

## Contexte

- **Survente** : 14 places de trop vendues pour un concert de 300. Cause identifiée à la lecture du code : le prototype compte les places puis insère la réservation, sans transaction ni verrou.
- **Code difficile à changer** : le prix par événement, estimé à 1 jour, en a pris 4 et a cassé l'envoi des billets pendant 2 jours. Routes, règles métier, SQL et e-mail sont dans un seul fichier.
- **Envoi bloquant** : le billet part pendant la requête. Si le SMTP tombe, le client reçoit une erreur 500 alors que sa réservation est enregistrée.
- **Besoin** : publier des événements, réserver de 1 à 10 places sans survente, annuler jusqu'à 24 h avant, envoyer un billet, exporter les réservations. Nous sommes trois.

## Options envisagées

1. **Réparer le prototype** (verrou et validation). Le plus rapide, et suffisant contre la survente. *Écartée comme cible* : le fichier unique reste aussi risqué à modifier.
2. **Monolithe modulaire** : un déploiement, une base, des modules séparés. Le plus simple à exploiter, avec des transactions locales partout. *Écartée de peu* : l'envoi des billets et le catalogue resteraient liés au déploiement des réservations, et l'isolation des modules reposerait sur notre seule discipline.
3. **Trois services : Catalogue, Réservation, Notification.** Pannes et déploiements isolés, mais un broker, trois bases et des données copiées à gérer. **Retenue.**
4. **Séparer aussi le stock des réservations.** *Écartée* : la règle « pas de survente » s'étendrait sur deux bases et demanderait une transaction distribuée.

## Décision

Nous remplaçons le prototype par trois services, chacun propriétaire de sa base PostgreSQL :

| Service          | Responsabilité                                      |
|------------------|-----------------------------------------------------|
| **Catalogue**    | créer, publier et consulter les événements          |
| **Réservation**  | places restantes, réservation, annulation, export   |
| **Notification** | envoyer les billets par e-mail                      |

- **Nous confions la capacité à Réservation seul.** Il vérifie et enregistre dans une même transaction, en verrouillant la ligne de l'événement (`SELECT … FOR UPDATE`).
- **Nous faisons communiquer les services par messages (RabbitMQ)**, sans appel synchrone entre eux : `ÉvénementPublié` (capacité, prix, date) de Catalogue vers Réservation, `RéservationConfirmée` de Réservation vers Notification.
- **Nous écrivons chaque message dans la base, dans la même transaction que la donnée** (*outbox*), puis nous le publions. Les consommateurs ignorent les doublons.
- **Nous figeons la capacité, le prix et la date à la publication**, pour que la copie de Réservation reste juste.

## Conséquences

- ✅ La règle de capacité tient dans un service et une transaction, même avec plusieurs instances de l'API.
- ✅ Si Notification ou le SMTP tombe, les ventes continuent et les billets partent au retour du service. Si Catalogue tombe, les événements déjà reçus restent réservables.
- ❌ Plus de composants à déployer, surveiller et tester : lourd pour trois personnes.
- ❌ Un événement publié n'est réservable qu'après un court délai, et un organisateur ne peut plus corriger sa capacité.
- ❌ Les réservations d'un même événement passent une par une.
- ⚠️ Le prototype peut survendre jusqu'à la bascule : un correctif provisoire est à décider séparément.
- ⚠️ À surveiller : l'attente sur le verrou lors des grosses ventes, les messages en retard ou en échec.
- ⚠️ Nous reviendrions au monolithe modulaire si la plupart des évolutions obligeaient à modifier plusieurs services à la fois.
