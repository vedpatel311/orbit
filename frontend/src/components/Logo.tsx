/** Orbit's mark: a satellite passing in front of its core. Uses the current text colour. */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <g transform="rotate(-32 32 32)">
        <path
          d="M5 26A28 12.5 0 0 1 59 26"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          opacity=".35"
        />
        <circle cx="32" cy="32" r="12" fill="#8B5CF6" />
        <path
          d="M59 38A28 12.5 0 0 1 5 38"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="59" cy="32" r="5" fill="currentColor" />
      </g>
    </svg>
  )
}
