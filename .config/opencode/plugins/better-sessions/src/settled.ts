import { compareUpdated, type SessionLike } from "./model"

export function settledRows<T extends { session: SessionLike }>(
  rows: T[],
  pins: readonly string[],
) {
  const ranks = new Map(pins.map((id, index) => [id, index]))
  return rows.sort((a, b) =>
    (ranks.get(a.session.id) ?? Infinity) - (ranks.get(b.session.id) ?? Infinity) || compareUpdated(a, b),
  ).slice(0, 100)
}
