import { describe, expect, it } from 'vitest'
import { parseRoute } from './nav'
import { formatAgo } from './backup'

describe('routes', () => {
  it('reads pages, and sends old Review and Practice links to Train', () => {
    expect(parseRoute('#/build/3')).toEqual({ page: 'build', id: 3 })
    expect(parseRoute('#/review/3')).toEqual({ page: 'train', id: 3 })
    expect(parseRoute('#/drill/3')).toEqual({ page: 'train', id: 3 })
    expect(parseRoute('#/')).toEqual({ page: 'root' })
    expect(parseRoute('')).toEqual({ page: 'root' })
  })

  it('says how long ago the last backup was', () => {
    const now = Date.UTC(2026, 11, 18, 12)
    expect(formatAgo(null, now)).toBe('never')
    expect(formatAgo(now - 3600_000, now)).toBe('today')
    expect(formatAgo(now - 30 * 3600_000, now)).toBe('yesterday')
    expect(formatAgo(now - 12 * 86_400_000, now)).toBe('12 days ago')
  })
})
