/**
 * Façade du cœur métier de la réservation (séance 2).
 *
 * C'est le SEUL point d'entrée qu'utilise le banc d'essai (`npm run banc`).
 * Les types ci-dessous sont le contrat commun à toutes les équipes : ne les changez pas.
 * Tout le reste (fichiers, classes, fonctions, stockage en mémoire…) est à vous.
 *
 * Contrat détaillé : contrat/facade-coeur-metier.md (à la racine du dépôt d'exercices).
 */
import { BookingUseCases } from './application/booking-use-cases.ts'
import type { Booking } from './domain/booking.ts'
import { InMemoryExclusiveRunner } from './infrastructure/in-memory-exclusive-runner.ts'
import { InMemoryBookingRepository } from './infrastructure/persistence/in-memory-booking-repository.ts'

/** Ce que le catalogue sait d'un événement. */
export interface EventInfo {
  id: string
  title: string
  startsAt: Date
  capacity: number
  priceCents: number
  currency: string
  status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED'
  organizerId: string
}

/** Ce que le cœur renvoie pour une réservation. */
export interface BookingView {
  id: string
  eventId: string
  userId: string
  quantity: number
  totalCents: number
  currency: string
  status: 'CONFIRMED' | 'CANCELLED'
  createdAt: Date
  cancelledAt: Date | null
}

/** Les codes d'erreur stables : une règle violée lève une erreur dont la propriété `code` vaut l'un d'eux. */
export type BookingErrorCode =
  | 'invalid-quantity'
  | 'invalid-batch-size'
  | 'event-not-found'
  | 'event-not-bookable'
  | 'event-sold-out'
  | 'booking-not-found'
  | 'cancellation-too-late'
  | 'booking-already-cancelled'

/** Ce que le banc (et demain, l'application) fournit au cœur. */
export interface BookingCoreDeps {
  /** L'heure courante. */
  now: () => Date
  /** Un identifiant neuf à chaque appel. */
  nextId: () => string
  /** Le catalogue : l'événement, ou `null` s'il n'existe pas. */
  findEvent: (eventId: string) => Promise<EventInfo | null>
}

export interface BookingCore {
  reserve(cmd: { eventId: string; userId: string; userEmail: string; quantity: number }): Promise<BookingView>
  /** Règle 13 : 1 à 4 réservations en une fois, tout ou rien. Résultats dans l'ordre de `items`. */
  reserveMany(cmd: {
    userId: string
    userEmail: string
    items: Array<{ eventId: string; quantity: number }>
  }): Promise<BookingView[]>
  cancel(cmd: { bookingId: string; userId: string }): Promise<BookingView>
  get(query: { bookingId: string; userId: string }): Promise<BookingView>
}

/** Assemble les couches. Aucune règle métier ici : elles vivent dans `domain/`. */
export function createBookingCore(deps: BookingCoreDeps): BookingCore {
  const useCases = new BookingUseCases({
    clock: { now: deps.now },
    ids: { nextId: deps.nextId },
    catalog: { findEvent: deps.findEvent },
    bookings: new InMemoryBookingRepository(),
    exclusive: new InMemoryExclusiveRunner(),
  })
  return {
    reserve: async (cmd) => toView(await useCases.reserve(cmd)),
    reserveMany: async (cmd) => (await useCases.reserveMany(cmd)).map(toView),
    cancel: async (cmd) => toView(await useCases.cancel(cmd)),
    get: async (query) => toView(await useCases.get(query)),
  }
}

function toView(booking: Booking): BookingView {
  return {
    id: booking.id,
    eventId: booking.eventId,
    userId: booking.userId,
    quantity: booking.quantity,
    totalCents: booking.totalCents,
    currency: booking.currency,
    status: booking.status,
    createdAt: new Date(booking.createdAt.getTime()),
    cancelledAt: booking.cancelledAt ? new Date(booking.cancelledAt.getTime()) : null,
  }
}
