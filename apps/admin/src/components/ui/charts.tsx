import { cn } from '@/lib/format';

type Series = readonly number[];

function bounds(series: Series): { min: number; max: number } {
  let max = 0;
  for (const value of series) if (value > max) max = value;
  return { min: 0, max: max === 0 ? 1 : max };
}

function toPath(series: Series, width: number, height: number, padding: number): string {
  if (series.length === 0) return '';
  const { min, max } = bounds(series);
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const step = series.length === 1 ? 0 : innerWidth / (series.length - 1);

  return series
    .map((value, index) => {
      const x = padding + index * step;
      const y = padding + innerHeight - ((value - min) / (max - min)) * innerHeight;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');
}

function toArea(series: Series, width: number, height: number, padding: number): string {
  if (series.length === 0) return '';
  const line = toPath(series, width, height, padding);
  const lastX = padding + (series.length === 1 ? 0 : width - padding * 2);
  const baseline = height - padding;
  return `${line} L${lastX.toFixed(2)} ${baseline} L${padding.toFixed(2)} ${baseline} Z`;
}

function lastPoint(
  series: Series,
  width: number,
  height: number,
  padding: number,
): { x: number; y: number } | null {
  if (series.length === 0) return null;
  const { min, max } = bounds(series);
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const step = series.length === 1 ? 0 : innerWidth / (series.length - 1);
  const value = series[series.length - 1] ?? 0;
  return {
    x: padding + (series.length - 1) * step,
    y: padding + innerHeight - ((value - min) / (max - min)) * innerHeight,
  };
}

/**
 * Monochrome trend line (`joy-dashboards` spec):
 * Single stroke + soft fade fill fading to 0, marked terminal dot, zero gridlines.
 */
export function Sparkline({
  data,
  width = 240,
  height = 52,
  stroke = 'var(--color-rose-600)',
  fill = 'rgba(140, 102, 33, 0.14)',
  ringColor = '#ffffff',
  label,
  labelClassName,
  className,
}: {
  data: Series;
  width?: number;
  height?: number;
  stroke?: string;
  fill?: string;
  ringColor?: string;
  label?: string;
  labelClassName?: string;
  className?: string;
}) {
  const padding = 4;
  const path = toPath(data, width, height, padding);
  const area = toArea(data, width, height, padding);
  const end = lastPoint(data, width, height, padding);
  const flat = data.every((value) => value === 0);

  return (
    <div className={cn('min-w-0', className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-14 w-full"
        role="presentation"
        aria-hidden="true"
        focusable="false"
      >
        {flat ? (
          <line
            x1={padding}
            y1={height - padding}
            x2={width - padding}
            y2={height - padding}
            stroke={stroke}
            strokeWidth={1.25}
            strokeDasharray="3 4"
            opacity={0.45}
          />
        ) : (
          <>
            <path d={area} fill={fill} />
            <path
              d={path}
              fill="none"
              stroke={stroke}
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            {end ? (
              <circle
                cx={end.x}
                cy={end.y}
                r={3}
                fill={stroke}
                stroke={ringColor}
                strokeWidth={1.5}
              />
            ) : null}
          </>
        )}
      </svg>
      {label ? <p className={cn('step-xs mt-2 text-ink-400', labelClassName)}>{label}</p> : null}
    </div>
  );
}

/**
 * Clean vertical bar series with soft pill caps.
 */
export function BarSeries({
  data,
  labels,
  height = 96,
  barClassName = 'bg-rose-500',
  emptyLabel = 'No days with activity in this window.',
}: {
  data: Series;
  labels: readonly string[];
  height?: number;
  barClassName?: string;
  emptyLabel?: string;
}) {
  const max = Math.max(...data, 0);

  if (max === 0) {
    return (
      <div className="flex items-center justify-center rounded-[12px] bg-cream-50 px-4 py-8">
        <p className="step-xs text-ink-400">{emptyLabel}</p>
      </div>
    );
  }

  return (
    <div
      className="flex items-end gap-1"
      style={{ height }}
      role="img"
      aria-label="Daily activity"
    >
      {data.map((value, index) => {
        const ratio = value / max;
        const barHeight = value === 0 ? 2 : Math.max(4, ratio * height);
        return (
          <div
            key={labels[index] ?? index}
            className={cn(
              'flex-1 rounded-t-[3px] transition-opacity duration-150 hover:opacity-80',
              value === 0 ? 'bg-panel-200' : barClassName,
            )}
            style={{ height: barHeight }}
            title={labels[index]}
          />
        );
      })}
    </div>
  );
}

export function ProportionBar({
  segments,
}: {
  segments: ReadonlyArray<{ label: string; value: number; className: string }>;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  if (total === 0) {
    return <div className="h-1.5 w-full rounded-full bg-panel-200" aria-hidden="true" />;
  }

  return (
    <div
      className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-panel-200"
      role="img"
      aria-label="Order status split"
    >
      {segments.map((segment) =>
        segment.value === 0 ? null : (
          <div
            key={segment.label}
            className={cn('first:rounded-l-full last:rounded-r-full', segment.className)}
            style={{ width: `${(segment.value / total) * 100}%` }}
            title={`${segment.label}: ${segment.value}`}
          />
        ),
      )}
    </div>
  );
}
