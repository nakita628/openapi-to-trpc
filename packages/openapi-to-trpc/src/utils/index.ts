/**
 * `text` with its first character in upper case.
 *
 * @example capitalize('users') // 'Users'
 */
export function capitalize(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

/**
 * The runs of letters and digits of `text`, in order.
 *
 * @example words('/user-profiles/{id}') // ['user', 'profiles', 'id']
 */
export function words(text: string): readonly string[] {
  return text.split(/[^A-Za-z0-9]+/u).filter(Boolean)
}

/**
 * `name` in kebab case: a change of case is a word break and an acronym is one word.
 *
 * @example toKebabCase('userAPIKeys') // 'user-api-keys'
 */
export function toKebabCase(name: string): string {
  return name
    .replaceAll(/[^0-9A-Za-z]+/gu, '-')
    .replaceAll(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, '$<lower>-$<upper>')
    .replaceAll(/(?<acronym>[A-Z])(?<word>[A-Z][a-z])/gu, '$<acronym>-$<word>')
    .replaceAll(/^-+|-+$/gu, '')
    .toLowerCase()
}

/**
 * `name` with its case and all but letters and digits ignored, to compare two names.
 *
 * @example looseName('.Well-Known') // 'wellknown'
 */
export function looseName(name: string): string {
  return name.replaceAll(/[^0-9A-Za-z]/gu, '').toLowerCase()
}

/**
 * The names in order, one that is taken already numbered from 2 until it is free.
 *
 * @example uniqueNames(['get', 'get', 'get2']) // ['get', 'get2', 'get22']
 */
export function uniqueNames(names: readonly string[]): readonly string[] {
  // Every name added is new to the set, so the set keeps one entry per name, in order.
  const unique = names.reduce((taken, name) => {
    const candidates = [name, ...Array.from(taken, (_, index) => `${name}${index + 2}`)]
    return taken.add(candidates.find((candidate) => !taken.has(candidate)) ?? name)
  }, new Set<string>())
  return [...unique]
}

/**
 * `text` with every edit applied: the range `start`..`end` of each replaced by its `text`. The
 * ranges are positions in `text` as given and do not overlap.
 *
 * @example applyEdits('a b c', [{ start: 2, end: 3, text: 'B' }]) // 'a B c'
 */
export function applyEdits(
  text: string,
  edits: readonly { readonly start: number; readonly end: number; readonly text: string }[],
): string {
  return edits
    .toSorted((a, b) => b.start - a.start)
    .reduce((acc, edit) => `${acc.slice(0, edit.start)}${edit.text}${acc.slice(edit.end)}`, text)
}

/**
 * The position of the first token of `code` at or after `position`: whitespace, line comments
 * and block comments are stepped over. The length of `code` when nothing follows.
 *
 * @example skipTrivia('a /* b *\/ , c', 1) // 10
 */
export function skipTrivia(code: string, position: number): number {
  const rest = code.slice(position)
  const trivia = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/u.exec(rest)
  return position + (trivia?.[0].length ?? 0)
}
