import { describe, expect, it } from 'vitest'
import { cancelBooking, createBooking, type Booking } from '../../src/domain/booking.ts'
import type { Event } from '../../src/domain/event.ts'

const HEURE = 3_600_000
const NOW = new Date('2030-06-01T08:00:00Z')
const EVENT: Event = {
  id: 'evt-1', startsAt: new Date(NOW.getTime() + 48 * HEURE),
  capacity: 10, priceCents: 1990, currency: 'EUR', status: 'PUBLISHED',
}
const reserve = (quantity: unknown, seatsAlreadyBooked = 0): Booking =>
  createBooking({ id: 'b-1', event: EVENT, userId: 'alice', userEmail: 'a@x.fr', quantity: quantity as number, seatsAlreadyBooked, now: NOW })

describe('Domaine – réservation', () => {
  it.each([NaN, '2', Infinity, -1, null, undefined])('refuse la quantité %s', (q) => {
    expect(() => reserve(q)).toThrow(expect.objectContaining({ code: 'invalid-quantity' }))
  })

  it("accepte s'il reste exactement assez de places, refuse au-delà", () => {
    expect(reserve(2, 8).quantity).toBe(2)
    expect(() => reserve(3, 8)).toThrow(expect.objectContaining({ code: 'event-sold-out' }))
  })

  it("refuse un événement qui commence à l'instant même", () => {
    expect(() =>
      createBooking({ id: 'b', event: { ...EVENT, startsAt: NOW }, userId: 'u', userEmail: 'e', quantity: 1, seatsAlreadyBooked: 0, now: NOW }),
    ).toThrow(expect.objectContaining({ code: 'event-not-bookable' }))
  })

  it("annulation : 24 h 01 avant OK, 23 h 59 avant refusée, sans modifier l'original", () => {
    const booking = reserve(1)
    const at = (msBeforeStart: number) => new Date(EVENT.startsAt.getTime() - msBeforeStart)
    expect(cancelBooking(booking, EVENT.startsAt, at(24 * HEURE + 60_000)).status).toBe('CANCELLED')
    expect(() => cancelBooking(booking, EVENT.startsAt, at(24 * HEURE - 60_000))).toThrow(
      expect.objectContaining({ code: 'cancellation-too-late' }),
    )
    expect(booking.status).toBe('CONFIRMED')
  })
})
