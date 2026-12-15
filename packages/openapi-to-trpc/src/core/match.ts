import { declaredNames } from '../merge/index.js'
import { looseName } from '../utils/index.js'

/** The routers of `routers` a router file declares: `users` for `const usersRouter = …`. */
function declaredRouters(code: string, routers: ReadonlySet<string>) {
  const declared = new Set(declaredNames(code))
  return [...routers].filter((router) => declared.has(`${router}Router`))
}

/**
 * The file of each router, without `.ts`. `names` is the expected name of each router,
 * `existing` the code of the files of the router directory by name, and `reserved` the names
 * there that the generator rewrites wholesale (`index`), which no router takes.
 *
 * A router stays in the file that declares it (`const usersRouter`): a project written in one
 * case keeps its files when `fileNameCase` is switched, and so does a file renamed by hand.
 * Among several such files the one named as expected comes first, then one whose name matches
 * once case and every character that is not a letter or a digit are ignored (`v1.0` and
 * `.well-known` for `v10` and `well-known`, as takibi-hono matches its handler files). A file is never handed to another router than the one it
 * holds, and a file that merely has a similar name (a helper) is not a router file. A router no
 * file declares takes the file named as expected when that declares no generated router, and is
 * otherwise new: it gets the expected name, numbered (`users-2`) when that is taken. No file is
 * taken twice, and two names that differ by case alone count as one, as a case-insensitive
 * filesystem has it.
 */
export function matchRouterFiles(
  names: ReadonlyMap<string, string>,
  existing: ReadonlyMap<string, string>,
  reserved: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  const routers = new Set(names.keys())
  const declared = new Map(
    Array.from(existing, ([file, code]) => [file, declaredRouters(code, routers)] as const),
  )
  const expected = new Set(names.values())
  // Every router first takes the holder named as expected, then every router one named
  // loosely so, and only then any other holder, so that no router takes the file of another.
  const picks: readonly ((holder: string, name: string) => boolean)[] = [
    (holder, name) => holder === name,
    (holder, name) => looseName(holder) === looseName(name),
    (holder) => !expected.has(holder),
  ]
  const owned = picks.reduce(
    (pass, isPick) =>
      [...names].reduce((files, [router, name]) => {
        if (files.has(router)) return files
        const taken = new Set(files.values())
        const file = [...declared].find(
          ([holder, list]) => !taken.has(holder) && list.includes(router) && isPick(holder, name),
        )?.[0]
        return file === undefined ? files : files.set(router, file)
      }, pass),
    new Map<string, string>(),
  )
  const matched = [...names].reduce((files, [router, name]) => {
    const isFree = declared.get(name)?.length === 0 && ![...files.values()].includes(name)
    return !files.has(router) && isFree ? files.set(router, name) : files
  }, owned)
  return [...names].reduce((files, [router, name]) => {
    if (files.has(router)) return files
    const taken = new Set(
      [...existing.keys(), ...reserved, ...files.values()].map((file) => file.toLowerCase()),
    )
    // One candidate more than there are names taken: one of them is free.
    const candidates = [name, ...Array.from(taken, (_, index) => `${name}-${index + 2}`)]
    const fresh = candidates.find((candidate) => !taken.has(candidate.toLowerCase()))
    return files.set(router, fresh ?? name)
  }, matched)
}
