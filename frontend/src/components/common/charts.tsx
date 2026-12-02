import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from 'recharts';
import { BarChart3, Table2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { EmptyState } from './states';
import { cn } from '@/lib/utils';

/** Reads chart colours from the CSS design tokens so the palette lives in one place (styles/index.css). */
function token(name: string) {
  if (typeof window === 'undefined') return '#193354';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#193354';
}

export function useChartColors() {
  return React.useMemo(
    () => ({
      navy: token('--brand-navy'),
      gold: token('--brand-gold'),
      grid: token('--app-border'),
      axis: token('--app-text-secondary'),
      text: token('--app-text'),
      success: token('--status-success'),
      warning: token('--status-warning'),
      danger: token('--status-danger'),
      info: token('--status-info'),
      neutral: token('--app-text-secondary'),
    }),
    [],
  );
}

/** Semantic colour per state value — status colours are reserved for states, never for arbitrary series. */
export function useStateColor() {
  const c = useChartColors();
  return (key: string) =>
    ({
      AVAILABLE: c.success, ISSUED: c.info, UNDER_MAINTENANCE: c.warning, MISSING: c.danger, DISPOSED: c.neutral,
      NEW: c.navy, GOOD: c.success, FAIR: c.warning, DAMAGED: c.danger, UNSERVICEABLE: c.neutral,
      DRAFT: c.neutral, PENDING: c.warning, APPROVED: c.info, REJECTED: c.danger, PARTIALLY_FULFILLED: c.gold,
      FULFILLED: c.success, CANCELLED: c.neutral,
    })[key] ?? c.navy;
}

function ChartTooltip({ active, payload, label, valueFormatter }: {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string }[];
  label?: string;
  valueFormatter?: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-label shadow-popover">
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-muted-foreground">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span>{p.name}:</span>
          <span className="font-medium text-foreground tabular-nums">
            {valueFormatter ? valueFormatter(Number(p.value)) : p.value}
          </span>
        </p>
      ))}
    </div>
  );
}

export interface ChartColumn<T> {
  key: keyof T & string;
  label: string;
  format?: (v: T[keyof T]) => React.ReactNode;
}

/**
 * Card wrapper with a Chart ⇄ Table toggle. The table view is the accessible
 * alternative to the graphic (screen readers, colour-vision deficiency, printing).
 */
export function ChartCard<T extends object>({
  title,
  description,
  data,
  columns,
  children,
  height = 260,
  className,
}: {
  title: string;
  description?: string;
  data: T[];
  columns: ChartColumn<T>[];
  children: React.ReactNode;
  height?: number;
  className?: string;
}) {
  const [view, setView] = React.useState<'chart' | 'table'>('chart');
  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle className="text-body font-semibold">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {data.length > 0 && (
          <div className="flex shrink-0 rounded-lg border border-border p-0.5" role="group" aria-label={`${title} view`}>
            {(['chart', 'table'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                aria-pressed={view === v}
                aria-label={v === 'chart' ? 'Show chart' : 'Show table'}
                className={cn(
                  'rounded-md p-1 text-muted-foreground hover:text-foreground',
                  view === v && 'bg-primary-soft text-primary',
                )}
              >
                {v === 'chart' ? <BarChart3 className="size-4" /> : <Table2 className="size-4" />}
              </button>
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="flex-1">
        {data.length === 0 ? (
          <EmptyState title="No data yet" description="This chart fills in as records are added." className="py-8" />
        ) : view === 'chart' ? (
          <div style={{ height }} role="img" aria-label={`${title} chart. Switch to the table view for the values.`}>
            {children}
          </div>
        ) : (
          <div className="max-h-[320px] overflow-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((c) => (
                    <TableHead key={c.key}>{c.label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((row, i) => (
                  <TableRow key={i}>
                    {columns.map((c) => (
                      <TableCell key={c.key} className="tabular-nums">
                        {c.format ? c.format(row[c.key]) : String(row[c.key] ?? '')}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const axisProps = (color: string) => ({
  tick: { fill: color, fontSize: 12 },
  tickLine: false,
  axisLine: false,
});

/** Horizontal bars, single hue (magnitude per category) or one semantic colour per state. */
export function HorizontalBars<T extends object>({
  data,
  labelKey,
  valueKey,
  seriesName = 'Count',
  colorFor,
}: {
  data: T[];
  labelKey: keyof T & string;
  valueKey: keyof T & string;
  seriesName?: string;
  colorFor?: (row: T) => string;
}) {
  const c = useChartColors();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data as Record<string, unknown>[]} layout="vertical" margin={{ left: 4, right: 32, top: 4, bottom: 4 }} barCategoryGap={6}>
        <CartesianGrid horizontal={false} stroke={c.grid} />
        <XAxis type="number" allowDecimals={false} {...axisProps(c.axis)} />
        <YAxis type="category" dataKey={labelKey as string} width={168} {...axisProps(c.axis)} />
        <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={<ChartTooltip />} />
        <Bar dataKey={valueKey as string} name={seriesName} fill={c.navy} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
          {colorFor && data.map((row, i) => <Cell key={i} fill={colorFor(row)} />)}
          <LabelList dataKey={valueKey as string} position="right" fill={c.text} fontSize={12} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Vertical bars over time; one or two series (navy, then gold) with a legend. */
export function MonthlyBars<T extends object>({
  data,
  xKey,
  series,
  valueFormatter,
}: {
  data: T[];
  xKey: keyof T & string;
  series: { key: keyof T & string; name: string }[];
  valueFormatter?: (v: number) => string;
}) {
  const c = useChartColors();
  const colors = [c.navy, c.gold];
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data as Record<string, unknown>[]} margin={{ left: -12, right: 8, top: 8, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke={c.grid} />
        <XAxis dataKey={xKey as string} {...axisProps(c.axis)} tickFormatter={formatMonth} />
        <YAxis allowDecimals={false} {...axisProps(c.axis)} />
        <Tooltip cursor={{ fill: c.grid, opacity: 0.4 }} content={<ChartTooltip valueFormatter={valueFormatter} />} labelFormatter={formatMonth} />
        {series.length > 1 && (
          <Legend
            iconType="square"
            iconSize={10}
            wrapperStyle={{ fontSize: 12 }}
            // Legend text wears the text colour; only the swatch carries the series colour.
            formatter={(value) => <span style={{ color: c.text }}>{value}</span>}
          />
        )}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key as string} name={s.name} fill={colors[i] ?? c.navy} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** "2026-03" → "Mar 2026" */
export function formatMonth(value: unknown) {
  const s = String(value);
  const [y, m] = s.split('-');
  if (!y || !m) return s;
  return new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
