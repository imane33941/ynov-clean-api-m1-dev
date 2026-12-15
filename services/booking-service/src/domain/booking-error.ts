/** Les codes d'erreur métier stables (aucun code HTTP ici). */
export type BookingErrorCode =
  | 'invalid-quantity'
  | 'invalid-batch-size'
  | 'event-not-found'
  | 'event-not-bookable'
  | 'event-sold-out'
  | 'booking-not-found'
  | 'cancellation-too-late'
  | 'booking-already-cancelled'

/** Une règle métier violée. Le banc ne regarde que `code`. */
export class BookingError extends Error {
  readonly code: BookingErrorCode

  constructor(code: BookingErrorCode, message: string) {
    super(message)
    this.name = 'BookingError'
    this.code = code
  }
}
