import type { ProjectColor } from '@/types'

/**
 * How far along something is, drawn as an orbit: the arc is what is done, and the body sits
 * where it has got to. With no value there is only the empty orbit.
 */
export function OrbitRing({
  value,
  color,
  size = 16,
  label,
}: {
  value: number | null
  color?: ProjectColor
  size?: number
  /** Without a label it is decoration beside text that says the same. */
  label?: string
}) {
  const stroke = size < 24 ? 2 : Math.max(2.5, size / 14)
  const body = stroke * (size < 24 ? 1.15 : 1.05)
  const radius = size / 2 - body - 0.5
  const around = 2 * Math.PI * radius
  const done = value ?? 0
  const angle = done * 2 * Math.PI - Math.PI / 2
  const centre = size / 2
  return (
    <span
      data-color={color}
      className="inline-flex shrink-0"
      {...(label
        ? {
            role: 'progressbar',
            'aria-label': label,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': Math.round(done * 100),
          }
        : { 'aria-hidden': true })}
    >
      <svg width={size} height={size} fill="none">
        <circle
          cx={centre}
          cy={centre}
          r={radius}
          stroke="var(--c)"
          strokeWidth={stroke}
          opacity={0.25}
        />
        {done > 0 && (
          <circle
            cx={centre}
            cy={centre}
            r={radius}
            stroke="var(--c)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${done * around} ${around}`}
            transform={`rotate(-90 ${centre} ${centre})`}
          />
        )}
        <circle
          cx={centre + radius * Math.cos(angle)}
          cy={centre + radius * Math.sin(angle)}
          r={body}
          fill="var(--c)"
        />
      </svg>
    </span>
  )
}
