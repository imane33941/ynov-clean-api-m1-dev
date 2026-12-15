import { BookingError } from './booking-error.ts'

/** Ce dont le domaine a besoin d'un événement pour décider (lecture seule). */
export interface Event {
  readonly id: string
  readonly startsAt: Date
  readonly capacity: number
  readonly priceCents: number
  readonly currency: string
  readonly status: 'DRAFT' | 'PUBLISHED' | 'CANCELLED'
}

/** Règle 2 : publié et pas encore commencé (début strictement après `now`). */
export function assertBookable(event: Event, now: Date): void {
  if (event.status !== 'PUBLISHED') {
    throw new BookingError('event-not-bookable', `L'événement ${event.id} n'est pas publié`)
  }
  if (event.startsAt.getTime() <= now.getTime()) {
    throw new BookingError('event-not-bookable', `L'événement ${event.id} a déjà commencé`)
  }
}
