/**
 * Profile identifiers are URL slugs: letters (any script), digits, hyphens,
 * underscores and percent-encoded characters. Reject anything else before it
 * reaches an upstream query.
 */
const ID_PATTERN = /^[\p{L}\p{N}_%.-]{2,120}$/u;

export function isValidPersonId(id: string): boolean {
  return ID_PATTERN.test(id);
}
