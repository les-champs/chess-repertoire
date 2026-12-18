import { describe, expect, it } from 'vitest'
import { highlight, matchScore, rank } from './search'

describe('command bar search', () => {
  it('needs every word, and prefers matches at word starts', () => {
    expect(matchScore('najd', 'Najdorf')).toBeGreaterThan(matchScore('dorf', 'Najdorf'))
    expect(matchScore('sic najd', 'Sicilian · Najdorf')).toBeGreaterThan(0)
    expect(matchScore('french', 'Sicilian · Najdorf')).toBe(-1)
  })

  it('ranks and limits results', () => {
    const items = ['Advance', 'Classical', 'Exchange', 'Advance (Short)']
    expect(rank(items, 'adv', (s) => s)).toEqual(['Advance', 'Advance (Short)'])
    expect(rank(items, '', (s) => s, 2)).toEqual(['Advance', 'Classical'])
  })

  it('marks the matching parts', () => {
    expect(highlight('najd', 'The Najdorf')).toEqual([['The ', false], ['Najd', true], ['orf', false]])
  })
})
