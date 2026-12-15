import { BookingError } from './booking-error.ts'
import { assertBookable, type Event } from './event.ts'

export const MIN_SEATS_PER_BOOKING = 1
export const MAX_SEATS_PER_BOOKING = 10
/** Règle 8 : on peut annuler jusqu'à 24 h avant le début, 24 h pile comprises. */
export const CANCELLATION_DEADLINE_MS = 24 * 60 * 60 * 1000

export type BookingStatus = 'CONFIRMED' | 'CANCELLED'

export interface Booking {
  readonly id: string
  readonly eventId: string
  readonly userId: string
  readonly userEmail: string
  readonly quantity: number
  readonly totalCents: number
  readonly currency: string
  readonly status: BookingStatus
  readonly createdAt: Date
  readonly cancelledAt: Date | null
}

/** Règle 1 : de 1 à 10 places, en nombre entier (refuse NaN, 2.5, "2"…). */
export function assertValidQuantity(quantity: unknown): asserts quantity is number {
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < MIN_SEATS_PER_BOOKING ||
    quantity > MAX_SEATS_PER_BOOKING
  ) {
    throw new BookingError(
      'invalid-quantity',
      `Une réservation porte sur ${MIN_SEATS_PER_BOOKING} à ${MAX_SEATS_PER_BOOKING} places entières`,
    )
  }
}

/** Règle 3 : jamais plus que la capacité ; « exactement assez » est accepté. */
export function assertEnoughSeats(event: Event, seatsAlreadyBooked: number, quantity: number): void {
  const remaining = event.capacity - seatsAlreadyBooked
  if (quantity > remaining) {
    throw new BookingError('event-sold-out', `Il reste ${Math.max(remaining, 0)} place(s) pour ${event.id}`)
  }
}

/** Crée une réservation confirmée, après avoir vérifié toutes les règles de réservation. */
export function createBooking(params: {
  id: string
  event: Event
  userId: string
  userEmail: string
  quantity: number
  seatsAlreadyBooked: number
  now: Date
}): Booking {
  const { id, event, userId, userEmail, quantity, seatsAlreadyBooked, now } = params
  assertValidQuantity(quantity)
  assertBookable(event, now)
  assertEnoughSeats(event, seatsAlreadyBooked, quantity)
  return {
    id,
    eventId: event.id,
    userId,
    userEmail,
    quantity,
    totalCents: quantity * event.priceCents, // règle 5 : entiers de centimes, aucun flottant
    currency: event.currency,
    status: 'CONFIRMED',
    createdAt: new Date(now.getTime()),
    cancelledAt: null,
  }
}

/** Règles 7 et 12 : pour un autre que le titulaire, la réservation n'existe pas. */
export function isOwnedBy(booking: Booking, userId: string): boolean {
  return booking.userId === userId
}

/** Règles 8, 9, 10, 11 : renvoie une NOUVELLE réservation annulée, ou lève sans rien changer. */
export function cancelBooking(booking: Booking, eventStartsAt: Date, now: Date): Booking {
  if (booking.status === 'CANCELLED') {
    throw new BookingError('booking-already-cancelled', `La réservation ${booking.id} est déjà annulée`)
  }
  if (eventStartsAt.getTime() - now.getTime() < CANCELLATION_DEADLINE_MS) {
    throw new BookingError('cancellation-too-late', 'Annulation impossible à moins de 24 h du début')
  }
  return { ...booking, status: 'CANCELLED', cancelledAt: new Date(now.getTime()) }
}
