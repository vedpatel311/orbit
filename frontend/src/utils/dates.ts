/** Calendar dates are 'YYYY-MM-DD' strings in local time; never parse them as UTC. */
export function toIso(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function fromIso(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

export const today = () => toIso(new Date())

export function addDays(iso: string, days: number) {
  const date = fromIso(iso)
  date.setDate(date.getDate() + days)
  return toIso(date)
}

export function startOfWeek(iso: string, monday: boolean) {
  const day = fromIso(iso).getDay()
  return addDays(iso, -(monday ? (day + 6) % 7 : day))
}

export function daysBetween(from: string, to: string) {
  return Math.round((fromIso(to).getTime() - fromIso(from).getTime()) / 86_400_000)
}

/** Shift on the wall clock, so 9:00 stays 9:00 across a clock change. */
export function shiftLocal(iso: string, days: number, minutes: number) {
  const d = new Date(iso)
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + days,
    d.getHours(),
    d.getMinutes() + minutes,
    d.getSeconds(),
  ).toISOString()
}

export function dueLabel(iso: string, now = today()) {
  const days = daysBetween(now, iso)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  const date = fromIso(iso)
  if (days > 1 && days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' })
  const sameYear = iso.slice(0, 4) === now.slice(0, 4)
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  })
}

export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')
}

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export const REPEATS: Record<string, string> = {
  '': 'Does not repeat',
  'FREQ=DAILY': 'Every day',
  'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR': 'Every weekday',
  'FREQ=WEEKLY': 'Every week',
  'FREQ=WEEKLY;INTERVAL=2': 'Every two weeks',
  'FREQ=MONTHLY': 'Every month',
  'FREQ=YEARLY': 'Every year',
}

export function repeatLabel(rule: string | null) {
  if (!rule) return REPEATS['']!
  if (REPEATS[rule]) return REPEATS[rule]!
  const day = rule.match(/^FREQ=WEEKLY;BYDAY=(MO|TU|WE|TH|FR|SA|SU)$/)?.[1]
  if (!day) return 'Custom repeat'
  const index = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].indexOf(day)
  const name = new Date(2024, 0, 1 + index).toLocaleDateString(undefined, { weekday: 'long' })
  return `Every ${name}`
}
