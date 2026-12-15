import { expect, it } from 'vitest'
import { BookingUseCases } from '../src/application/booking-use-cases.ts'
import type { Booking } from '../src/domain/booking.ts'
import { createBookingCore, type EventInfo } from '../src/facade.ts'
import { InMemoryExclusiveRunner } from '../src/infrastructure/in-memory-exclusive-runner.ts'
import { InMemoryBookingRepository } from '../src/infrastructure/persistence/in-memory-booking-repository.ts'

const NOW = new Date('2030-06-01T08:00:00Z')
const event = (capacity: number): EventInfo => ({
  id: 'evt-1', title: 'Concert', startsAt: new Date(NOW.getTime() + 10 * 24 * 3_600_000),
  capacity, priceCents: 2500, currency: 'EUR', status: 'PUBLISHED', organizerId: 'org-1',
})
const yieldALot = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

function core(capacity: number) {
  let n = 0
  return createBookingCore({
    now: () => new Date(NOW.getTime()),
    nextId: () => `id-${++n}`,
    findEvent: async (id) => { await yieldALot(); return id === 'evt-1' ? event(capacity) : null },
  })
}

it('annulation et réservation simultanées sur un événement complet', async () => {
  const c = core(2)
  const alice = await c.reserve({ eventId: 'evt-1', userId: 'alice', userEmail: 'a', quantity: 2 })
  const [cancel, bob] = await Promise.allSettled([
    c.cancel({ bookingId: alice.id, userId: 'alice' }),
    c.reserve({ eventId: 'evt-1', userId: 'bob', userEmail: 'b', quantity: 2 }),
  ])
  expect(cancel.status).toBe('fulfilled')
  // Selon l'ordre, bob passe ou non, mais jamais plus de 2 places confirmées.
  const third = await c.reserve({ eventId: 'evt-1', userId: 'chloe', userEmail: 'c', quantity: 1 }).catch((e) => e)
  expect(bob.status === 'fulfilled' ? third.code : third.status).toBe(bob.status === 'fulfilled' ? 'event-sold-out' : 'CONFIRMED')
})

it('deux annulations simultanées : une seule passe', async () => {
  const c = core(4)
  const b = await c.reserve({ eventId: 'evt-1', userId: 'alice', userEmail: 'a', quantity: 2 })
  const results = await Promise.allSettled([
    c.cancel({ bookingId: b.id, userId: 'alice' }),
    c.cancel({ bookingId: b.id, userId: 'alice' }),
  ])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
})

it("modifier la vue renvoyée ne modifie pas la réservation stockée", async () => {
  const c = core(10)
  const b = await c.reserve({ eventId: 'evt-1', userId: 'alice', userEmail: 'a', quantity: 2 })
  ;(b as { status: string }).status = 'CANCELLED'
  b.createdAt.setFullYear(1990)
  const again = await c.get({ bookingId: b.id, userId: 'alice' })
  expect(again.status).toBe('CONFIRMED')
  expect(again.createdAt.getTime()).toBe(NOW.getTime())
})

it('Expert : la protection tient même si le stockage rend la main avant d’enregistrer', async () => {
  class SlowRepository extends InMemoryBookingRepository {
    override async save(booking: Booking) { await yieldALot(); return super.save(booking) }
    override async confirmedSeatsFor(eventId: string) { await yieldALot(); return super.confirmedSeatsFor(eventId) }
  }
  let n = 0
  const useCases = new BookingUseCases({
    clock: { now: () => NOW },
    ids: { nextId: () => `id-${++n}` },
    catalog: { findEvent: async () => event(10) },
    bookings: new SlowRepository(),
    exclusive: new InMemoryExclusiveRunner(),
  })
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) => useCases.reserve({ eventId: 'evt-1', userId: `u${i}`, userEmail: 'x', quantity: 2 })),
  )
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
})
