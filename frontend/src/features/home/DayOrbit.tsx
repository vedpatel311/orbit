import type { Occurrence, ProjectColor } from '@/types'
import { formatTime, fromIso, toIso } from '@/utils/dates'

const SIZE = 236
const CENTRE = SIZE / 2
const RADIUS = 92

/** Midnight is at the bottom and noon at the top, the way the sun goes round. */
const angleAt = (hours: number) => (hours / 24) * 2 * Math.PI + Math.PI / 2
const point = (hours: number, radius: number) => ({
  x: CENTRE + radius * Math.cos(angleAt(hours)),
  y: CENTRE + radius * Math.sin(angleAt(hours)),
})

function arc(from: number, to: number, radius: number) {
  const a = point(from, radius)
  const b = point(to, radius)
  return `M${a.x} ${a.y}A${radius} ${radius} 0 ${to - from > 12 ? 1 : 0} 1 ${b.x} ${b.y}`
}

export function inWords(minutes: number) {
  if (minutes < 1) return 'now'
  if (minutes < 60) return `in ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest && hours < 6 ? `in ${hours} h ${rest} min` : `in ${hours} h`
}

/** Today as one orbit: the body is now, and the arcs are what is on the calendar. */
export function DayOrbit({
  now,
  events,
  colorOf,
}: {
  now: Date
  events: Occurrence[]
  colorOf: (event: Occurrence) => ProjectColor | undefined
}) {
  const midnight = fromIso(toIso(now)).getTime()
  const hoursAt = (iso: string) => {
    const date = new Date(iso)
    if (date.getTime() <= midnight) return 0
    return toIso(date) > toIso(now) ? 24 : date.getHours() + date.getMinutes() / 60
  }
  const timed = events
    .filter((e) => !e.all_day)
    .sort((a, b) => a.starts_at!.localeCompare(b.starts_at!))
  const hour = now.getHours() + now.getMinutes() / 60
  const body = point(hour, RADIUS)
  const current = timed.find((e) => new Date(e.starts_at!) <= now && new Date(e.ends_at!) > now)
  const next = timed.find((e) => new Date(e.starts_at!) > now)
  const shown = current ?? next
  const detail = current
    ? `until ${formatTime(current.ends_at!)}`
    : next && inWords(Math.round((Date.parse(next.starts_at!) - now.getTime()) / 60_000))
  const summary = timed.map((e) => `${e.title} at ${formatTime(e.starts_at!)}`).join(', ')

  return (
    <div
      role="img"
      aria-label={`Your day. ${summary || 'Nothing on the calendar'}.`}
      className="relative shrink-0"
      style={{ width: SIZE, height: SIZE }}
    >
      <svg width={SIZE} height={SIZE} fill="none">
        <circle cx={CENTRE} cy={CENTRE} r={RADIUS} stroke="var(--line)" strokeWidth={2} />
        {hour > 0.05 && (
          <path d={arc(0, hour, RADIUS)} stroke="var(--faint)" strokeWidth={2} opacity={0.45} />
        )}
        {Array.from({ length: 24 }, (_, h) => {
          const a = point(h, RADIUS + 9)
          const b = point(h, RADIUS + (h % 6 ? 11 : 14))
          return (
            <path
              key={h}
              d={`M${a.x} ${a.y}L${b.x} ${b.y}`}
              stroke="var(--faint)"
              opacity={h % 6 ? 0.4 : 0.9}
            />
          )
        })}
        {timed.map((e) => {
          const from = hoursAt(e.starts_at!)
          const to = Math.max(hoursAt(e.ends_at!), from + 0.35)
          return (
            <path
              key={e.id + e.occurrence}
              data-color={colorOf(e)}
              d={arc(from, Math.min(to, 23.99), RADIUS)}
              stroke="var(--c)"
              strokeWidth={9}
              strokeLinecap="round"
              opacity={new Date(e.ends_at!) < now ? 0.35 : 1}
            >
              <title>{`${e.title}, ${formatTime(e.starts_at!)}`}</title>
            </path>
          )
        })}
        <circle
          cx={body.x}
          cy={body.y}
          r={8}
          fill="var(--ink)"
          stroke="var(--bg)"
          strokeWidth={3}
        />
      </svg>
      <div className="absolute inset-10 flex flex-col items-center justify-center text-center">
        <span className="text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {formatTime(now.toISOString())}
        </span>
        {shown ? (
          <>
            <span className="mt-2.5 line-clamp-2 max-w-32 text-[13px] leading-tight font-medium">
              {shown.title}
            </span>
            <span className="mt-0.5 text-xs text-faint">{detail}</span>
          </>
        ) : (
          <span className="mt-2 max-w-28 text-xs text-faint">
            {timed.length ? 'Nothing else today' : 'A clear day'}
          </span>
        )}
      </div>
    </div>
  )
}
