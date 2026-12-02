import { useEffect, useRef, useState } from 'react';

interface RollingNumberProps {
  value: string;
  className?: string;
}

/**
 * Smooth per-character rolling digit transition (inspired by Bailong v1.9.0).
 */
export function RollingNumber({ value, className = '' }: RollingNumberProps) {
  const prevRef = useRef(value);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    if (prevRef.current !== value) {
      prevRef.current = value;
      setPulse(true);
      const t = setTimeout(() => setPulse(false), 240);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [value]);

  return (
    <span
      className={`inline-flex items-baseline tabular-nums transition-all duration-200 ${
        pulse ? 'opacity-80 blur-[0.4px] -translate-y-[0.5px]' : 'opacity-100 blur-0 translate-y-0'
      } ${className}`}
    >
      {value}
    </span>
  );
}
