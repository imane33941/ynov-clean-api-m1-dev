import type { BookingRepository } from '../../application/ports.ts'
import type { Booking } from '../../domain/booking.ts'

/** Stockage en mémoire. On copie à l'entrée et à la sortie : personne ne modifie l'état stocké par référence. */
export class InMemoryBookingRepository implements BookingRepository {
  private readonly rows = new Map<string, Booking>()

  async findById(bookingId: string): Promise<Booking | null> {
    const row = this.rows.get(bookingId)
    return row ? copy(row) : null
  }

  async save(booking: Booking): Promise<void> {
    this.rows.set(booking.id, copy(booking))
  }

  async confirmedSeatsFor(eventId: string): Promise<number> {
    let seats = 0
    for (const row of this.rows.values()) {
      if (row.eventId === eventId && row.status === 'CONFIRMED') seats += row.quantity
    }
    return seats
  }
}

function copy(booking: Booking): Booking {
  return {
    ...booking,
    createdAt: new Date(booking.createdAt.getTime()),
    cancelledAt: booking.cancelledAt ? new Date(booking.cancelledAt.getTime()) : null,
  }
}
