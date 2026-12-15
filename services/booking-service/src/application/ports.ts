import type { Booking } from '../domain/booking.ts'
import type { Event } from '../domain/event.ts'

/** Les besoins techniques des cas d'utilisation, dits en langage métier. */

export interface Clock {
  now(): Date
}

export interface IdGenerator {
  nextId(): string
}

export interface EventCatalog {
  findEvent(eventId: string): Promise<Event | null>
}

export interface BookingRepository {
  findById(bookingId: string): Promise<Booking | null>
  save(booking: Booking): Promise<void>
  /** Somme des places des réservations CONFIRMÉES de l'événement. */
  confirmedSeatsFor(eventId: string): Promise<number>
}

/**
 * Exécute `work` seul pour une clé donnée : deux travaux sur la même clé ne s'entrelacent jamais.
 * C'est ce qui empêche la survente (règle 4) : « compter puis enregistrer » devient indivisible.
 */
export interface ExclusiveRunner {
  runExclusive<T>(key: string, work: () => Promise<T>): Promise<T>
}
