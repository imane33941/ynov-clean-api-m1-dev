import { BookingError } from '../domain/booking-error.ts'
import { assertValidQuantity, cancelBooking, createBooking, isOwnedBy, type Booking } from '../domain/booking.ts'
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

  /** Règles 7 et 12 : « pas à toi » et « n'existe pas » sont indiscernables. */
  private async findOwned(bookingId: string, userId: string): Promise<Booking> {
    const booking = await this.deps.bookings.findById(bookingId)
    if (!booking || !isOwnedBy(booking, userId)) {
      throw new BookingError('booking-not-found', `Réservation ${bookingId} introuvable`)
    }
    return booking
  }
}
