import { BookingError } from '../domain/booking-error.ts'
import {
  assertValidBatchSize,
  assertValidQuantity,
  cancelBooking,
  createBooking,
  isOwnedBy,
  type Booking,
} from '../domain/booking.ts'
import type { Event } from '../domain/event.ts'
import type { BookingRepository, Clock, EventCatalog, ExclusiveRunner, IdGenerator } from './ports.ts'

export interface BookingUseCasesDeps {
  clock: Clock
  ids: IdGenerator
  catalog: EventCatalog
  bookings: BookingRepository
  exclusive: ExclusiveRunner
}

export class BookingUseCases {
  constructor(private readonly deps: BookingUseCasesDeps) {}

  async reserve(cmd: { eventId: string; userId: string; userEmail: string; quantity: number }): Promise<Booking> {
    const { clock, ids, catalog, bookings, exclusive } = this.deps
    assertValidQuantity(cmd.quantity) // échoue tôt, sans appeler le catalogue
    const event = await catalog.findEvent(cmd.eventId)
    if (!event) throw new BookingError('event-not-found', `Événement ${cmd.eventId} introuvable`)

    // Section critique par événement : compter les places et enregistrer, sans entrelacement.
    return exclusive.runExclusive(`event:${event.id}`, async () => {
      const seatsAlreadyBooked = await bookings.confirmedSeatsFor(event.id)
      const booking = createBooking({
        id: ids.nextId(),
        event,
        userId: cmd.userId,
        userEmail: cmd.userEmail,
        quantity: cmd.quantity,
        seatsAlreadyBooked,
        now: clock.now(),
      })
      await bookings.save(booking)
      return booking
    })
  }

  /**
   * Règle 13 : de 1 à 4 réservations en une fois, sur un ou plusieurs événements, tout ou rien.
   * Chaque réservation suit les règles 1 à 6 ; si l'une est refusée, aucune n'est enregistrée.
   */
  async reserveMany(cmd: {
    userId: string
    userEmail: string
    items: ReadonlyArray<{ eventId: string; quantity: number }>
  }): Promise<Booking[]> {
    const { clock, ids, catalog, bookings } = this.deps
    assertValidBatchSize(cmd.items)
    for (const item of cmd.items) assertValidQuantity(item.quantity) // échoue tôt, sans appeler le catalogue

    const events = new Map<string, Event>()
    for (const { eventId } of cmd.items) {
      if (events.has(eventId)) continue
      const event = await catalog.findEvent(eventId)
      if (!event) throw new BookingError('event-not-found', `Événement ${eventId} introuvable`)
      events.set(eventId, event)
    }

    // Tous les événements du lot sont verrouillés en même temps, dans un ordre fixe (pas d'interblocage).
    const eventIds = [...events.keys()].sort()
    return this.runExclusiveOnAll(eventIds, async () => {
      const now = clock.now()
      const seatsBooked = new Map<string, number>()
      for (const eventId of eventIds) seatsBooked.set(eventId, await bookings.confirmedSeatsFor(eventId))

      // On construit tout avant d'enregistrer quoi que ce soit : un refus n'a laissé aucune trace.
      const created = cmd.items.map((item) => {
        const event = events.get(item.eventId)!
        const booking = createBooking({
          id: ids.nextId(),
          event,
          userId: cmd.userId,
          userEmail: cmd.userEmail,
          quantity: item.quantity,
          seatsAlreadyBooked: seatsBooked.get(event.id)!, // inclut les places déjà prises par ce lot
          now,
        })
        seatsBooked.set(event.id, seatsBooked.get(event.id)! + booking.quantity)
        return booking
      })
      for (const booking of created) await bookings.save(booking)
      return created
    })
  }

  async cancel(cmd: { bookingId: string; userId: string }): Promise<Booking> {
    const { clock, catalog, bookings, exclusive } = this.deps
    const found = await this.findOwned(cmd.bookingId, cmd.userId)

    // Même verrou que reserve : une annulation libère des places de cet événement.
    return exclusive.runExclusive(`event:${found.eventId}`, async () => {
      const current = await this.findOwned(cmd.bookingId, cmd.userId) // relu sous verrou
      const event = await catalog.findEvent(current.eventId)
      if (!event) throw new BookingError('event-not-found', `Événement ${current.eventId} introuvable`)
      const cancelled = cancelBooking(current, event.startsAt, clock.now())
      await bookings.save(cancelled)
      return cancelled
    })
  }

  async get(query: { bookingId: string; userId: string }): Promise<Booking> {
    return this.findOwned(query.bookingId, query.userId)
  }

  /** Prend les verrous de `eventIds` dans l'ordre donné, puis exécute `work` en les tenant tous. */
  private runExclusiveOnAll<T>(eventIds: readonly string[], work: () => Promise<T>): Promise<T> {
    const [first, ...rest] = eventIds
    if (first === undefined) return work()
    return this.deps.exclusive.runExclusive(`event:${first}`, () => this.runExclusiveOnAll(rest, work))
  }

  /** Règles 7 et 12 : « pas à toi » et « n'existe pas » sont indiscernables. */
  private async findOwned(bookingId: string, userId: string): Promise<Booking> {
    const booking = await this.deps.bookings.findById(bookingId)
    if (!booking || !isOwnedBy(booking, userId)) {
      throw new BookingError('booking-not-found', `Réservation ${bookingId} introuvable`)
    }
    return booking
  }
}
