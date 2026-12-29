import type { Learning } from '@/types'

const percent = (share: number) => `${Math.round(share * 100)}%`

/** Says what was learned, and never more than what was measured. */
export function learnedHint(l: Learning): string {
  const said = `You accepted ${l.accepted} and dismissed ${l.dismissed} suggested connections.`
  if (l.score === null || l.baseline === null)
    return `${said} Ranking by likeness until there are ${l.needed}, with ${l.needed_of_each} of each.`
  const measured = `On answers it hadn’t seen, it put ${percent(l.score)} in the right order, and likeness ${percent(l.baseline)}.`
  return l.active
    ? `${said} They now decide the order. ${measured}`
    : `${said} Still ranking by likeness, because learning isn’t clearly better yet. ${measured}`
}
