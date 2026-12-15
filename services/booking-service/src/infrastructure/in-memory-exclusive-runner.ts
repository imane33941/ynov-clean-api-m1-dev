import type { ExclusiveRunner } from '../application/ports.ts'

/**
 * File d'attente par clé, dans un seul processus Node : chaque travail attend la fin du précédent
 * sur la même clé. Suffisant en mémoire ; avec plusieurs instances et une base, il faudra un
 * verrou côté base (SELECT … FOR UPDATE, ou une contrainte) : séance 3.
 */
export class InMemoryExclusiveRunner implements ExclusiveRunner {
  private readonly tails = new Map<string, Promise<void>>()

  async runExclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    const result = previous.then(work)
    const tail = result.then(
      () => undefined,
      () => undefined, // un travail en échec ne bloque pas les suivants
    )
    this.tails.set(key, tail)
    try {
      return await result
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key)
    }
  }
}
