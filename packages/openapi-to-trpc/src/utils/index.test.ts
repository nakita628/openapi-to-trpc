import { describe, expect, it } from 'vite-plus/test'

import {
  applyEdits,
  capitalize,
  looseName,
  skipTrivia,
  toKebabCase,
  uniqueNames,
  words,
} from './index.js'

describe('capitalize', () => {
  it.each([
    ['users', 'Users'],
    ['Users', 'Users'],
    ['userProfiles', 'UserProfiles'],
    ['1st', '1st'],
    ['', ''],
  ])('writes %j as %j', (text, expected) => {
    expect(capitalize(text)).toBe(expected)
  })
})

describe('words', () => {
  it.each([
    ['/user-profiles/{id}', ['user', 'profiles', 'id']],
    ['real_time.events', ['real', 'time', 'events']],
    ['userProfiles', ['userProfiles']],
    ['/', []],
    ['', []],
  ])('reads %j as %j', (text, expected) => {
    expect(words(text)).toStrictEqual(expected)
  })
})

describe('toKebabCase', () => {
  it.each([
    ['users', 'users'],
    ['realTimeEvents', 'real-time-events'],
    ['userAPIKeys', 'user-api-keys'],
    ['v10', 'v10'],
    ['oauth2Clients', 'oauth2-clients'],
    ['_2fa', '2fa'],
    ['well.known', 'well-known'],
    ['_', ''],
  ])('writes %j as %j', (name, expected) => {
    expect(toKebabCase(name)).toBe(expected)
  })
})

describe('looseName', () => {
  it.each([
    ['Real_Time', 'realtime'],
    ['v1.0', 'v10'],
    ['.well-known', 'wellknown'],
    ['Users', 'users'],
    ['--', ''],
  ])('reads %j as %j', (name, expected) => {
    expect(looseName(name)).toBe(expected)
  })
})

describe('uniqueNames', () => {
  it.each([
    [
      ['get', 'post'],
      ['get', 'post'],
    ],
    [
      ['get', 'get', 'get'],
      ['get', 'get2', 'get3'],
    ],
    [
      ['get', 'get2', 'get'],
      ['get', 'get2', 'get3'],
    ],
    [
      ['get', 'get', 'get2'],
      ['get', 'get2', 'get22'],
    ],
    [[], []],
  ])('numbers %j as %j', (names, expected) => {
    expect(uniqueNames(names)).toStrictEqual(expected)
  })
})

describe('applyEdits', () => {
  it('replaces each range by its text, whatever order the edits come in', () => {
    expect(
      applyEdits('a b c', [
        { start: 0, end: 1, text: 'A' },
        { start: 4, end: 5, text: 'CC' },
        { start: 2, end: 3, text: '' },
      ]),
    ).toBe('A  CC')
  })

  it('inserts at an empty range', () => {
    expect(applyEdits('ac', [{ start: 1, end: 1, text: 'b' }])).toBe('abc')
  })

  it('returns the text as it is without edits', () => {
    expect(applyEdits('a b c', [])).toBe('a b c')
  })
})

describe('skipTrivia', () => {
  it.each([
    ['a , b', 1, 2],
    ['a, b', 1, 1],
    ['a // , not this one\n, b', 1, 20],
    ['a /* , nor this */ , b', 1, 19],
    ['a /* one */ // two\n /* three */ }', 1, 32],
    ['a  ', 1, 3],
  ])('steps over the trivia of %j from %i to %i', (code, position, expected) => {
    expect(skipTrivia(code, position)).toBe(expected)
  })
})
