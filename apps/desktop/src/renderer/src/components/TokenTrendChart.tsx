import { useState } from 'react';
import {
  formatCurrency,
  formatTokens,
  type CurrencyCode,
  type SeriesBucket
} from '@agpet/core';
import type { ThemePalette } from '../styles/themes';

interface TokenTrendChartProps {
  buckets: SeriesBucket[];
  theme: ThemePalette;
  currency: CurrencyCode;
  exchangeRate: number;
  height?: number;
  compact?: boolean;
}

export function TokenTrendChart({
  buckets,
  theme,
  currency,
  exchangeRate,
  height = 84,
  compact = true
}: TokenTrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!buckets || buckets.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-[11px]"
        style={{ height, color: theme.textMuted }}
      >
        暂无记录
      </div>
    );
  }

  const maxTokens = Math.max(1, ...buckets.map((b) => b.totalTokens));
  const maxAvg = Math.max(1, ...buckets.map((b) => b.avgTokPerTurn));

  const vbW = compact ? 240 : 640;
  const vbH = compact ? 92 : 210;
  const padX = compact ? 4 : 14;
  const padTop = compact ? 10 : 18;
  const padBottom = compact ? 16 : 24;
  const chartW = vbW - padX * 2;
  const chartH = vbH - padTop - padBottom;

  const step = chartW / buckets.length;
  const barW = Math.max(2.5, Math.min(compact ? 7 : 18, step * 0.62));

  // Build smooth SVG polyline for trend curve (weighted moving average of tokens or avgTokPerTurn)
  const curvePoints = buckets.map((b, i) => {
    const x = padX + i * step + step / 2;
    const norm =
      b.responses > 0
        ? Math.min(1, (b.totalTokens / maxTokens) * 0.65 + (b.avgTokPerTurn / maxAvg) * 0.35)
        : 0;
    const y = padTop + chartH * (1 - norm * 0.92);
    return { x, y };
  });

  const linePath = curvePoints
    .map((pt, i) => {
      if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      const prev = curvePoints[i - 1];
      const cx = ((prev.x + pt.x) / 2).toFixed(1);
      return `C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    })
    .join(' ');

  const hovered = hoverIdx !== null ? buckets[hoverIdx] : null;
  const hoveredModels = hovered
    ? Object.entries(hovered.byModel).sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 3)
    : [];

  const firstLabel = buckets[0]?.label ?? '';
  const midLabel = buckets[Math.floor(buckets.length / 2)]?.label ?? '';
  const lastLabel = buckets[buckets.length - 1]?.label ?? '';

  return (
    <div className="relative w-full select-none" style={{ height }}>
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="h-full w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Subtle horizontal guide lines in non-compact mode */}
        {!compact && (
          <g stroke={theme.divider} strokeDasharray="3 3" strokeWidth="1">
            <line x1={padX} y1={padTop} x2={vbW - padX} y2={padTop} />
            <line x1={padX} y1={padTop + chartH / 2} x2={vbW - padX} y2={padTop + chartH / 2} />
            <line x1={padX} y1={padTop + chartH} x2={vbW - padX} y2={padTop + chartH} />
          </g>
        )}

        {/* Bars */}
        {buckets.map((b, i) => {
          const ratio = b.totalTokens / maxTokens;
          const h = b.totalTokens > 0 ? Math.max(3, ratio * chartH) : 1.5;
          const x = padX + i * step + (step - barW) / 2;
          const y = padTop + chartH - h;
          const isHovered = hoverIdx === i;
          return (
            <g key={b.key}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={Math.min(3, barW / 2)}
                fill={isHovered ? theme.barHover : theme.barColor}
                opacity={b.totalTokens > 0 ? (isHovered ? 1 : 0.84) : 0.22}
                className="transition-colors duration-150"
              />
              {/* Invisible wide hover target */}
              <rect
                x={padX + i * step}
                y={0}
                width={step}
                height={vbH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {/* Smooth overlay line */}
        <path
          d={linePath}
          fill="none"
          stroke={theme.lineColor}
          strokeWidth={compact ? 1.8 : 2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.9}
          className="pointer-events-none"
        />

        {/* Hovered marker dot */}
        {hoverIdx !== null && curvePoints[hoverIdx] && (
          <circle
            cx={curvePoints[hoverIdx].x}
            cy={curvePoints[hoverIdx].y}
            r={compact ? 3 : 4}
            fill={theme.barHover}
            stroke={theme.cardBg}
            strokeWidth={1.5}
            className="pointer-events-none"
          />
        )}

        {/* X-axis labels */}
        <g fill={theme.textMuted} fontSize={compact ? 11 : 11}>
          <text x={padX} y={vbH - 2} textAnchor="start">
            {firstLabel}
          </text>
          <text x={vbW / 2} y={vbH - 2} textAnchor="middle">
            {midLabel}
          </text>
          <text x={vbW - padX} y={vbH - 2} textAnchor="end">
            {lastLabel}
          </text>
        </g>
      </svg>

      {/* Rich floating hover tooltip (Bailong v1.9.0 style with model cost breakdown) */}
      {hovered && (
        <div
          className="pointer-events-none absolute -top-2 right-0 z-30 min-w-[165px] -translate-y-full rounded-xl border px-2.5 py-2 text-[11px] shadow-xl backdrop-blur-md"
          style={{
            backgroundColor: theme.cardBg,
            borderColor: theme.cardBorder,
            color: theme.textPrimary
          }}
        >
          <div className="flex items-center justify-between gap-3 font-semibold">
            <span>{hovered.label}</span>
            <span style={{ color: theme.accent }}>
              {formatCurrency(hovered.costUsd, currency, exchangeRate)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px]" style={{ color: theme.textSecondary }}>
            <span>总量 {formatTokens(hovered.totalTokens)}</span>
            <span>{hovered.responses} 回合</span>
          </div>
          {hoveredModels.length > 0 && (
            <div className="mt-1.5 space-y-0.5 border-t pt-1 text-[10px]" style={{ borderColor: theme.divider }}>
              {hoveredModels.map(([m, v]) => (
                <div key={m} className="flex items-center justify-between gap-2">
                  <span className="max-w-[95px] truncate" style={{ color: theme.textSecondary }}>
                    {m}
                  </span>
                  <span className="tabular-nums" style={{ color: theme.textPrimary }}>
                    {formatTokens(v.tokens)} · {formatCurrency(v.costUsd, currency, exchangeRate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
