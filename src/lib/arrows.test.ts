import { describe, expect, it } from 'vitest'
import { ARROW_COLORS, arrowColorFor, autoArrowColor, parseMark } from './arrows'
import { parsePgn, pgnToEdges } from './pgn'

describe('arrow colors', () => {
  it('colors by main line, side line and marks', () => {
    expect(autoArrowColor({}, true)).toBe('green')
    expect(autoArrowColor({}, false)).toBe('blue')
    expect(autoArrowColor({ mark: '?!' }, true)).toBe('yellow')
    expect(autoArrowColor({ mark: '?' }, false)).toBe('red')
    expect(autoArrowColor({ mark: '??' }, true)).toBe('red')
  })
  it('uses the color the user picked', () => {
    expect(arrowColorFor({ mark: '??', arrowColor: 'purple' }, true)).toBe(ARROW_COLORS.purple)
    expect(arrowColorFor({}, false)).toBe(ARROW_COLORS.blue)
  })
  it('reads PGN marks and NAGs', () => {
    expect(parseMark('?!')).toBe('?!')
    expect(parseMark('$4')).toBe('??')
    expect(parseMark('!')).toBeUndefined()
    expect(parseMark('$1')).toBeUndefined()
  })
})

describe('PGN marks', () => {
  it('keeps inaccuracy/mistake/blunder marks from symbols and NAGs', () => {
    const [game] = parsePgn('1. e4 e5 2. Nf3 Nc6?! (2... f6? 3. Nxe5 $2 Qe7 $4) 3. Bb5! *')
    const nc6 = game.moves[0].children[0].children[0].children[0]
    expect(nc6.san).toBe('Nc6')
    expect(nc6.mark).toBe('?!')
    const f6 = game.moves[0].children[0].children[0].children[1]
    expect(f6.mark).toBe('?')
    expect(f6.children[0].mark).toBe('?')
    expect(f6.children[0].children[0].mark).toBe('??')
    expect(nc6.children[0].mark).toBeUndefined() // "!" is not stored
    const { edges } = pgnToEdges('1. e4 e5 2. Nf3 Nc6?! *', 1)
    expect(edges.find((e) => e.san === 'Nc6')!.mark).toBe('?!')
  })
})
