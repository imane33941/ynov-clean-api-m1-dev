import { describe, expect, it } from 'vitest'
import { createBookingCore, type EventInfo } from '../src/facade.ts'

/** Règle 13 : de 1 à 4 réservations en une fois, sur un ou plusieurs événements, tout ou rien. */

const NOW = new Date('2030-06-01T08:00:00Z')
const DAY = 24 * 3_600_000
const event = (id: string, capacity: number, over: Partial<EventInfo> = {}): EventInfo => ({
  id, title: id, startsAt: new Date(NOW.getTime() + 10 * DAY),
  capacity, priceCents: 1990, currency: 'EUR', status: 'PUBLISHED', organizerId: 'org-1', ...over,
})
const yieldALot = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

function core(...events: EventInfo[]) {
  let n = 0
  return createBookingCore({
    now: () => new Date(NOW.getTime()),
    nextId: () => `id-${++n}`,
    findEvent: async (id) => { await yieldALot(); return events.find((e) => e.id === id) ?? null },
  })
}
const alice = { userId: 'alice', userEmail: 'alice@exemple.fr' }
const codeOf = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code: string }) => e.code)

describe('reserveMany', () => {
  it('4 réservations sur 4 événements différents : toutes confirmées, dans l’ordre demandé', async () => {
    const c = core(event('a', 10), event('b', 10), event('c', 10), event('d', 10))
    const result = await c.reserveMany({
      ...alice,
      items: [
        { eventId: 'a', quantity: 1 }, { eventId: 'b', quantity: 2 },
        { eventId: 'c', quantity: 3 }, { eventId: 'd', quantity: 10 },
      ],
    })
    expect(result.map((b) => [b.eventId, b.quantity, b.totalCents, b.status])).toEqual([
      ['a', 1, 1990, 'CONFIRMED'], ['b', 2, 3980, 'CONFIRMED'],
      ['c', 3, 5970, 'CONFIRMED'], ['d', 10, 19900, 'CONFIRMED'],
    ])
    for (const b of result) expect((await c.get({ bookingId: b.id, userId: 'alice' })).status).toBe('CONFIRMED')
  })

  it.each([
    ['vide', 0],
    ['de 5', 5],
  ])('un lot %s est refusé (invalid-batch-size)', async (_, size) => {
    const c = core(event('a', 100))
    const items = Array.from({ length: size }, () => ({ eventId: 'a', quantity: 1 }))
    expect(await codeOf(c.reserveMany({ ...alice, items }))).toBe('invalid-batch-size')
  })

  it('un lot qui n’est pas une liste est refusé (invalid-batch-size)', async () => {
    const c = core(event('a', 100))
    expect(await codeOf(c.reserveMany({ ...alice, items: 'a' as never }))).toBe('invalid-batch-size')
  })

  it('tout ou rien : si la 4e est complète, les 3 premières ne sont pas enregistrées', async () => {
    const c = core(event('a', 10), event('b', 10), event('c', 10), event('full', 1))
    const refused = c.reserveMany({
      ...alice,
      items: [
        { eventId: 'a', quantity: 10 }, { eventId: 'b', quantity: 10 },
        { eventId: 'c', quantity: 10 }, { eventId: 'full', quantity: 2 },
      ],
    })
    expect(await codeOf(refused)).toBe('event-sold-out')
    // Rien n'a été pris : les trois premiers événements ont encore toutes leurs places.
    for (const eventId of ['a', 'b', 'c']) {
      await expect(c.reserve({ ...alice, eventId, quantity: 10 })).resolves.toMatchObject({ status: 'CONFIRMED' })
    }
  })

  it.each([
    ['invalid-quantity', [{ eventId: 'a', quantity: 2 }, { eventId: 'b', quantity: 11 }]],
    ['event-not-found', [{ eventId: 'a', quantity: 2 }, { eventId: 'nope', quantity: 1 }]],
    ['event-not-bookable', [{ eventId: 'a', quantity: 2 }, { eventId: 'draft', quantity: 1 }]],
  ])('une seule réservation invalide (%s) fait refuser tout le lot', async (code, items) => {
    const c = core(event('a', 2), event('b', 10), event('draft', 10, { status: 'DRAFT' }))
    expect(await codeOf(c.reserveMany({ ...alice, items }))).toBe(code)
    await expect(c.reserve({ ...alice, eventId: 'a', quantity: 2 })).resolves.toMatchObject({ status: 'CONFIRMED' })
  })

  it('deux réservations du lot sur le même événement se comptent ensemble', async () => {
    const c = core(event('a', 10))
    const items = [{ eventId: 'a', quantity: 6 }, { eventId: 'a', quantity: 5 }]
    expect(await codeOf(c.reserveMany({ ...alice, items }))).toBe('event-sold-out')
    const ok = await c.reserveMany({ ...alice, items: [{ eventId: 'a', quantity: 6 }, { eventId: 'a', quantity: 4 }] })
    expect(ok).toHaveLength(2)
    expect(await codeOf(c.reserve({ ...alice, eventId: 'a', quantity: 1 }))).toBe('event-sold-out')
  })

  it('pas de survente : lots simultanés qui se croisent sur les mêmes événements', async () => {
    const c = core(event('a', 10), event('b', 10))
    // Ordres inversés d'un lot à l'autre : un verrouillage naïf s'interbloquerait ici.
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        c.reserveMany({
          userId: `u${i}`, userEmail: 'x',
          items: i % 2 ? [{ eventId: 'a', quantity: 2 }, { eventId: 'b', quantity: 2 }]
                       : [{ eventId: 'b', quantity: 2 }, { eventId: 'a', quantity: 2 }],
        }),
      ),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
  })

  it('lots et réservations simples simultanés : jamais plus que la capacité', async () => {
    const c = core(event('a', 10), event('b', 100))
    const results = await Promise.allSettled([
      ...Array.from({ length: 4 }, (_, i) =>
        c.reserveMany({ userId: `m${i}`, userEmail: 'x', items: [{ eventId: 'b', quantity: 1 }, { eventId: 'a', quantity: 2 }] })),
      ...Array.from({ length: 4 }, (_, i) => c.reserve({ userId: `s${i}`, userEmail: 'x', eventId: 'a', quantity: 2 })),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5)
  })
})
