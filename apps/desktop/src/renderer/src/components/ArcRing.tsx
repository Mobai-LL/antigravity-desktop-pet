interface ArcRingProps {
  percent: number; // 0..100
  size?: number;
  strokeWidth?: number;
  trackColor: string;
  fillColor: string;
  label?: string;
  labelClassName?: string;
}

/**
 * Full 360-degree circular progress gauge.
 */
export function ArcRing({
  percent,
  size = 28,
  strokeWidth = 3.2,
  trackColor,
  fillColor,
  label,
  labelClassName = 'text-[8px] font-bold leading-none tabular-nums'
}: ArcRingProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        {clamped > 0 && (
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={fillColor}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap={clamped >= 100 ? 'butt' : 'round'}
            className="transition-all duration-500"
          />
        )}
      </svg>
      {label && (
        <span className={`absolute ${labelClassName}`}>
          {label}
        </span>
      )}
    </div>
  );
}
