/**
 * Matching for the command bar: each word of the query must appear in the
 * text. Matches at the start of the text or of a word rank higher.
 */
export function matchScore(query: string, text: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return 0
  const hay = text.toLowerCase()
  let score = 0
  for (const w of words) {
    const at = hay.indexOf(w)
    if (at < 0) return -1
    if (at === 0) score += 3
    else if (/[\s.:,·(–-]/.test(hay[at - 1])) score += 2
    else score += 1
  }
  return score
}

/** Parts of `text` to show in bold for a query: [text, isMatch] pairs. */
export function highlight(query: string, text: string): [string, boolean][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const marked = new Array<boolean>(text.length).fill(false)
  const hay = text.toLowerCase()
  for (const w of words) {
    const at = hay.indexOf(w)
    if (at >= 0) marked.fill(true, at, at + w.length)
  }
  const out: [string, boolean][] = []
  for (let i = 0; i < text.length; i++) {
    const last = out.at(-1)
    if (last && last[1] === marked[i]) last[0] += text[i]
    else out.push([text[i], marked[i]])
  }
  return out
}

/** Keep the items that match, best first (ties keep their order), at most `limit`. */
export function rank<T>(items: T[], query: string, text: (item: T) => string, limit = Infinity): T[] {
  if (!query.trim()) return items.slice(0, limit)
  return items
    .map((item, i) => ({ item, i, score: matchScore(query, text(item)) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item)
}
