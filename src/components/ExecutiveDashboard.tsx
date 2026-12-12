import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  DollarSign,
  Filter,
  HeartHandshake,
  RefreshCw,
  RotateCcw,
  Sparkles,
  TrendingDown,
  UserMinus,
  Users,
} from 'lucide-react';
import type { Data, Layout } from 'plotly.js';
import { PlotlyChart } from './PlotlyChart';
import {
  DashboardFilters,
  DatasetBundle,
  TrainedAttritionSuite,
} from '../types/workforce';
import {
  computeExecutiveAnalytics,
  formatCAD,
  formatPct,
} from '../utils/analytics';

interface ExecutiveSummaryResponse {
  headline: string;
  overview: string;
  keyFindings: string[];
  recommendations: string[];
  methodNote: string;
}

interface ExecutiveDashboardProps {
  bundle: DatasetBundle;
  suite: TrainedAttritionSuite;
  isDark: boolean;
}

const DEFAULT_FILTERS: DashboardFilters = {
  department: 'All',
  jobRole: 'All',
  workLocation: 'All',
  shiftPattern: 'All',
};

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  bundle,
  suite,
  isDark,
}) => {
  const [filters, setFilters] = useState<DashboardFilters>(DEFAULT_FILTERS);
  const [aiSummary, setAiSummary] = useState<ExecutiveSummaryResponse | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [summaryFilterKey, setSummaryFilterKey] = useState<string>('');
  const initialFetchDone = useRef(false);

  // Reset filters when dataset source changes
  useEffect(() => {
    setFilters(DEFAULT_FILTERS);
    initialFetchDone.current = false;
  }, [bundle.sourceName, bundle.loadedAt]);

  const availableRoles = useMemo(() => {
    if (filters.department === 'All') return bundle.uniqueValues.jobRoles;
    return bundle.uniqueValues.rolesByDepartment[filters.department] ?? bundle.uniqueValues.jobRoles;
  }, [bundle.uniqueValues, filters.department]);

  const analytics = useMemo(
    () => computeExecutiveAnalytics(bundle, suite, filters),
    [bundle, suite, filters]
  );

  const filterKey = `${filters.department}|${filters.jobRole}|${filters.workLocation}|${filters.shiftPattern}|${bundle.loadedAt}`;
  const hasActiveFilters =
    filters.department !== 'All' ||
    filters.jobRole !== 'All' ||
    filters.workLocation !== 'All' ||
    filters.shiftPattern !== 'All';

  const scopeLabel = useMemo(() => {
    const parts: string[] = [];
    if (filters.department !== 'All') parts.push(filters.department);
    if (filters.jobRole !== 'All') parts.push(filters.jobRole);
    if (filters.workLocation !== 'All') parts.push(filters.workLocation);
    if (filters.shiftPattern !== 'All') parts.push(`${filters.shiftPattern} Shift`);
    return parts.length > 0 ? parts.join(' · ') : 'All Forge Oil & Gas Operations';
  }, [filters]);

  const generateExecutiveSummary = useCallback(async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/insights/executive-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scopeLabel,
          referenceDate: bundle.referenceDate,
          activeCount: analytics.activeCount,
          recentExitCount: analytics.recentExitCount,
          historicalAttritionRate: analytics.historicalAttritionRate,
          eligibleHistoricalCount: analytics.eligibleHistoricalCount,
          avgSatisfaction: analytics.avgSatisfaction,
          avgMonthlyOvertime: analytics.avgMonthlyOvertime,
          expectedDepartures90: analytics.forecast90.expectedDepartures,
          departuresCiLow: analytics.forecast90.departuresCiLow,
          departuresCiHigh: analytics.forecast90.departuresCiHigh,
          expectedCostCAD: analytics.forecast90.expectedCostCAD,
          topDepartments: analytics.departmentAttrition.slice(0, 5),
          topCorrelations: analytics.correlationMatrix.attritionCorrelations.slice(0, 6),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Request failed (${res.status})`);
      }
      setAiSummary(data);
      setSummaryFilterKey(filterKey);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to generate executive summary.'
      );
    } finally {
      setAiLoading(false);
    }
  }, [analytics, bundle.referenceDate, filterKey, scopeLabel]);

  useEffect(() => {
    if (!initialFetchDone.current && analytics.activeCount > 0) {
      initialFetchDone.current = true;
      generateExecutiveSummary();
    }
  }, [analytics.activeCount, generateExecutiveSummary]);

  const isSummaryStale = Boolean(aiSummary && summaryFilterKey && summaryFilterKey !== filterKey);

  // Shared Plotly theme settings
  const chartText = isDark ? '#D4D4DC' : '#3F3F46';
  const chartMuted = isDark ? '#9CA3AF' : '#71717A';
  const chartGrid = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.08)';
  const hoverBg = isDark ? '#1E1E24' : '#FFFFFF';
  const hoverBorder = isDark ? '#3F3F46' : '#E4E4E7';

  const baseLayout = useMemo<Partial<Layout>>(
    () => ({
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 12 },
      hoverlabel: {
        bgcolor: hoverBg,
        bordercolor: hoverBorder,
        font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 12 },
      },
      margin: { t: 20, r: 20, b: 48, l: 52 },
    }),
    [chartText, hoverBg, hoverBorder]
  );

  // 1. Historical Attrition Trends Chart
  const trendData = useMemo<Data[]>(
    () => [
      {
        type: 'bar',
        name: 'Snapshot Observations',
        x: analytics.quarterlyTrends.map((q) => q.quarter),
        y: analytics.quarterlyTrends.map((q) => q.observations),
        yaxis: 'y2',
        marker: {
          color: isDark ? 'rgba(139, 92, 246, 0.22)' : 'rgba(139, 92, 246, 0.16)',
          line: { color: 'rgba(139, 92, 246, 0.45)', width: 1 },
        },
        hovertemplate: '%{x}<br>Historical Snapshot Obs: %{y}<extra></extra>',
      },
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: '90-Day Attrition Rate (%)',
        x: analytics.quarterlyTrends.map((q) => q.quarter),
        y: analytics.quarterlyTrends.map((q) => Number(q.attritionRate.toFixed(1))),
        line: { color: '#FF6B00', width: 3, shape: 'spline' },
        marker: { color: '#FF6B00', size: 8, line: { color: isDark ? '#16161A' : '#FFFFFF', width: 2 } },
        fill: 'tozeroy',
        fillcolor: isDark ? 'rgba(255, 107, 0, 0.14)' : 'rgba(255, 107, 0, 0.09)',
        hovertemplate: '%{x}<br>90-Day Attrition Rate: %{y:.1f}%<extra></extra>',
      },
    ],
    [analytics.quarterlyTrends, isDark]
  );

  const trendLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 290,
      margin: { t: 16, r: 52, b: 48, l: 48 },
      legend: { orientation: 'h', y: 1.14, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartMuted } },
      yaxis: {
        title: { text: 'Attrition Rate (%)', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        rangemode: 'tozero',
        ticksuffix: '%',
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis2: {
        title: { text: 'Snapshot Obs.', font: { size: 11, color: chartMuted } },
        overlaying: 'y',
        side: 'right',
        gridcolor: 'transparent',
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [baseLayout, chartGrid, chartMuted]
  );

  // 2. Department Attrition Rate Chart
  const deptAttrData = useMemo<Data[]>(() => {
    const reversed = [...analytics.departmentAttrition].reverse();
    return [
      {
        type: 'bar',
        orientation: 'h',
        y: reversed.map((d) => d.department),
        x: reversed.map((d) => Number(d.attritionRate.toFixed(1))),
        text: reversed.map((d) => `${d.attritionRate.toFixed(1)}% (n=${d.observations})`),
        textposition: 'outside',
        cliponaxis: false,
        marker: {
          color: reversed.map((d) =>
            d.attritionRate >= 33
              ? '#FF6B00'
              : d.attritionRate >= 28
                ? '#FF8C42'
                : '#06B6D4'
          ),
          line: { width: 0 },
        },
        hovertemplate: '%{y}<br>90-Day Attrition: %{x:.1f}%<extra></extra>',
      },
    ];
  }, [analytics.departmentAttrition]);

  const deptAttrLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 290,
      margin: { t: 12, r: 92, b: 36, l: 116 },
      xaxis: {
        gridcolor: chartGrid,
        ticksuffix: '%',
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
    }),
    [baseLayout, chartGrid, chartMuted, chartText]
  );

  // 3. Job Satisfaction vs Attrition
  const satData = useMemo<Data[]>(
    () => [
      {
        type: 'bar',
        x: analytics.satisfactionVsAttrition.map((s) => s.label),
        y: analytics.satisfactionVsAttrition.map((s) => Number(s.attritionRate.toFixed(1))),
        text: analytics.satisfactionVsAttrition.map((s) => `${s.attritionRate.toFixed(1)}%`),
        textposition: 'outside',
        cliponaxis: false,
        marker: {
          color: ['#DC2626', '#FF6B00', '#F59E0B', '#06B6D4', '#10B981'],
        },
        customdata: analytics.satisfactionVsAttrition.map((s) => [s.exits, s.observations]),
        hovertemplate:
          '%{x}<br>90-Day Attrition: %{y:.1f}%<br>Resigned: %{customdata[0]} of %{customdata[1]} obs.<extra></extra>',
      },
    ],
    [analytics.satisfactionVsAttrition]
  );

  const satLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 280,
      margin: { t: 24, r: 18, b: 48, l: 48 },
      xaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
      yaxis: {
        title: { text: '90-Day Attrition (%)', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        ticksuffix: '%',
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [baseLayout, chartGrid, chartMuted, chartText]
  );

  // 4. Overtime & Workload Analysis
  const otWorkloadData = useMemo<Data[]>(() => {
    const otBuckets = ['Low (0–10 hrs)', 'Moderate (11–20 hrs)', 'High (21–30+ hrs)'];
    const tiers = [
      { label: 'Manageable (1–2)', color: '#10B981' },
      { label: 'Moderate (3)', color: '#F59E0B' },
      { label: 'Heavy (4–5)', color: '#FF6B00' },
    ];
    return tiers.map((tier) => {
      const ys = otBuckets.map((ot) => {
        const cell = analytics.overtimeWorkloadMatrix.find(
          (m) => m.overtimeBucket === ot && m.workloadTier === tier.label
        );
        return cell ? Number(cell.attritionRate.toFixed(1)) : 0;
      });
      const counts = otBuckets.map((ot) => {
        const cell = analytics.overtimeWorkloadMatrix.find(
          (m) => m.overtimeBucket === ot && m.workloadTier === tier.label
        );
        return cell ? cell.observations : 0;
      });
      return {
        type: 'bar',
        name: `Workload: ${tier.label}`,
        x: otBuckets,
        y: ys,
        customdata: counts,
        marker: { color: tier.color },
        hovertemplate:
          '%{x}<br>' +
          `Workload ${tier.label}<br>90-Day Attrition: %{y:.1f}% (n=%{customdata})<extra></extra>`,
      };
    });
  }, [analytics.overtimeWorkloadMatrix]);

  const otWorkloadLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 280,
      barmode: 'group',
      margin: { t: 28, r: 16, b: 44, l: 48 },
      legend: { orientation: 'h', y: 1.15, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
      yaxis: {
        title: { text: '90-Day Attrition (%)', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        ticksuffix: '%',
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [baseLayout, chartGrid, chartMuted, chartText]
  );

  // 5. Retention Factors: Retained vs Resigned
  const retentionData = useMemo<Data[]>(() => {
    const items = [...analytics.retentionFactorComparison].reverse();
    return [
      {
        type: 'bar',
        orientation: 'h',
        name: 'Retained (Active at 90d)',
        y: items.map((i) => i.factor),
        x: items.map((i) => Number(i.retainedNorm.toFixed(1))),
        customdata: items.map((i) => `${i.retainedMean.toFixed(2)}${i.unit}`),
        marker: { color: '#10B981' },
        hovertemplate: '%{y}<br>Retained Mean: %{customdata} (%{x:.0f}% of scale)<extra></extra>',
      },
      {
        type: 'bar',
        orientation: 'h',
        name: 'Resigned (Within 90d)',
        y: items.map((i) => i.factor),
        x: items.map((i) => Number(i.resignedNorm.toFixed(1))),
        customdata: items.map((i) => `${i.resignedMean.toFixed(2)}${i.unit}`),
        marker: { color: '#FF6B00' },
        hovertemplate: '%{y}<br>Resigned Mean: %{customdata} (%{x:.0f}% of scale)<extra></extra>',
      },
    ];
  }, [analytics.retentionFactorComparison]);

  const retentionLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 290,
      barmode: 'group',
      margin: { t: 28, r: 20, b: 36, l: 122 },
      legend: { orientation: 'h', y: 1.14, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: {
        title: { text: 'Normalized Scale (%)', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        range: [0, 100],
        ticksuffix: '%',
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
    }),
    [baseLayout, chartGrid, chartMuted, chartText]
  );

  // 6. Departmental Workforce Distribution by Location
  const distributionData = useMemo<Data[]>(() => {
    const locColors: Record<string, string> = {
      Calgary: '#FF6B00',
      'Fort McMurray': '#8B5CF6',
      'Grande Prairie': '#06B6D4',
    };
    const locations = bundle.uniqueValues.workLocations;
    return locations.map((loc, idx) => ({
      type: 'bar',
      name: loc,
      x: analytics.departmentDistribution.map((d) => d.department),
      y: analytics.departmentDistribution.map((d) => d.byLocation[loc] ?? 0),
      marker: {
        color:
          locColors[loc] ?? ['#FF6B00', '#8B5CF6', '#06B6D4', '#10B981', '#F59E0B'][idx % 5],
      },
      hovertemplate: `%{x} · ${loc}<br>Active Headcount: %{y}<extra></extra>`,
    }));
  }, [analytics.departmentDistribution, bundle.uniqueValues.workLocations]);

  const distributionLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 290,
      barmode: 'stack',
      margin: { t: 28, r: 16, b: 74, l: 44 },
      legend: { orientation: 'h', y: 1.14, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: {
        gridcolor: 'transparent',
        tickangle: -25,
        tickfont: { size: 11, color: chartText },
      },
      yaxis: {
        title: { text: 'Active Employees', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [baseLayout, chartGrid, chartMuted, chartText]
  );

  // 7. Correlation Heat Map
  const corrData = useMemo<Data[]>(() => {
    const { labels, values } = analytics.correlationMatrix;
    return [
      {
        type: 'heatmap',
        x: labels,
        y: labels,
        z: values,
        zmin: -1,
        zmax: 1,
        colorscale: [
          [0, '#06B6D4'],
          [0.25, '#67E8F9'],
          [0.5, isDark ? '#23232A' : '#F4F4F5'],
          [0.75, '#FF8C42'],
          [1, '#FF6B00'],
        ],
        text: values.map((row) => row.map((v) => v.toFixed(2))) as unknown as string[],
        texttemplate: '%{text}',
        textfont: { size: 10, family: 'JetBrains Mono, monospace', color: chartText },
        hovertemplate: '%{y} vs %{x}<br>Pearson r = %{z:.2f}<extra></extra>',
        colorbar: {
          title: { text: 'Pearson r', font: { size: 11, color: chartMuted } },
          thickness: 12,
          tickfont: { size: 10, color: chartMuted },
        },
      },
    ];
  }, [analytics.correlationMatrix, chartMuted, chartText, isDark]);

  const corrLayout = useMemo<Partial<Layout>>(
    () => ({
      ...baseLayout,
      height: 430,
      margin: { t: 16, r: 30, b: 84, l: 96 },
      xaxis: { tickangle: -35, tickfont: { size: 11, color: chartText }, gridcolor: 'transparent' },
      yaxis: { autorange: 'reversed', tickfont: { size: 11, color: chartText }, gridcolor: 'transparent' },
    }),
    [baseLayout, chartText]
  );

  const kpiCards = [
    {
      label: 'Total Active Employees',
      value: analytics.activeCount.toLocaleString('en-CA'),
      sub: `Snapshot ${bundle.referenceDate}`,
      icon: Users,
      accent: 'text-[#FF6B00]',
    },
    {
      label: 'Recent Resignations',
      value: String(analytics.recentExitCount),
      sub: 'Voluntary exits (last 30 days)',
      icon: UserMinus,
      accent: 'text-[#DC2626] dark:text-[#F87171]',
    },
    {
      label: 'Historical 90-Day Attrition',
      value: formatPct(analytics.historicalAttritionRate),
      sub: `${analytics.historicalAttritionCount} exits / ${analytics.eligibleHistoricalCount} eligible obs.`,
      icon: TrendingDown,
      accent: 'text-[#8B5CF6]',
    },
    {
      label: 'Avg. Employee Satisfaction',
      value: `${analytics.avgSatisfaction.toFixed(2)} / 5`,
      sub: `Mgr support ${analytics.avgManagerSupport.toFixed(2)} / 5`,
      icon: HeartHandshake,
      accent: 'text-[#10B981]',
    },
    {
      label: 'Avg. Monthly Overtime',
      value: `${analytics.avgMonthlyOvertime.toFixed(1)} hrs`,
      sub: `Avg workload ${analytics.avgWorkload.toFixed(2)} / 5`,
      icon: Clock,
      accent: 'text-[#F59E0B]',
    },
    {
      label: 'Expected 90-Day Departures',
      value: analytics.forecast90.expectedDepartures.toFixed(1),
      sub: `95% CI: ${analytics.forecast90.departuresCiLow.toFixed(1)}–${analytics.forecast90.departuresCiHigh.toFixed(1)} employees`,
      icon: AlertCircle,
      accent: 'text-[#FF6B00]',
    },
    {
      label: 'Est. Replacement Cost',
      value: formatCAD(analytics.forecast90.expectedCostCAD),
      sub: `95% CI: ${formatCAD(analytics.forecast90.costCiLow)}–${formatCAD(analytics.forecast90.costCiHigh)}`,
      icon: DollarSign,
      accent: 'text-[#06B6D4]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Title & Context */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171717] dark:text-[#F5F5F7] text-balance">
            Executive Workforce Dashboard
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Descriptive and diagnostic attrition overview for Forge Oil &amp; Gas · Reference date{' '}
            <span className="font-mono font-medium text-[#171717] dark:text-neutral-200">
              {bundle.referenceDate}
            </span>{' '}
            · Synthetic demonstration dataset
          </p>
        </div>
        <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
          {analytics.activeCount} active · {analytics.eligibleHistoricalCount} eligible historical ·{' '}
          {analytics.recentExitCount} recent exits
        </div>
      </div>

      {/* Filter Bar */}
      <section
        aria-label="Workforce Filters"
        className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#16161A]"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400 mr-1">
            <Filter className="h-3.5 w-3.5 text-[#FF6B00]" />
            <span>Filters</span>
          </div>

          <select
            aria-label="Filter by Department"
            value={filters.department}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                department: e.target.value,
                jobRole: 'All',
              }))
            }
            className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
          >
            <option value="All">All Departments</option>
            {bundle.uniqueValues.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Job Role"
            value={filters.jobRole}
            onChange={(e) => setFilters((prev) => ({ ...prev, jobRole: e.target.value }))}
            className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
          >
            <option value="All">All Job Roles</option>
            {availableRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Work Location"
            value={filters.workLocation}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, workLocation: e.target.value }))
            }
            className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
          >
            <option value="All">All Locations</option>
            {bundle.uniqueValues.workLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Shift Pattern"
            value={filters.shiftPattern}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, shiftPattern: e.target.value }))
            }
            className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
          >
            <option value="All">All Shift Patterns</option>
            {bundle.uniqueValues.shiftPatterns.map((s) => (
              <option key={s} value={s}>
                {s} Shift
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-700 dark:text-neutral-300 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Filters
            </button>
          )}
        </div>
      </section>

      {/* Empty Filter State Guard */}
      {analytics.activeCount === 0 && analytics.eligibleHistoricalCount === 0 ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center dark:border-neutral-800 dark:bg-[#16161A]">
          <p className="text-base font-semibold text-[#171717] dark:text-neutral-100">
            No workforce records match the selected filter combination.
          </p>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Broaden one or more filters to view active headcount, historical trends, and forecasts.
          </p>
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_FILTERS)}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#FF6B00] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#FF8C42]"
          >
            <RotateCcw className="h-4 w-4" />
            Reset All Filters
          </button>
        </div>
      ) : (
        <>
          {/* 7 Executive KPI Cards */}
          <section
            aria-label="Key Workforce Metrics"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            {kpiCards.map((kpi, idx) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className={`rounded-xl border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#16161A] dark:hover:border-neutral-700 ${
                    idx === 6 ? 'sm:col-span-2 lg:col-span-2' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      {kpi.label}
                    </span>
                    <Icon className={`h-4 w-4 shrink-0 ${kpi.accent}`} />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                    {kpi.sub}
                  </div>
                </div>
              );
            })}
          </section>

          {/* AI Executive Summary Panel */}
          <section
            aria-label="AI Executive Summary"
            className="rounded-xl border border-[#FF6B00]/25 bg-[#FFF0E5]/45 p-5 dark:border-[#FF6B00]/30 dark:bg-[#1D1612]"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-[#FF6B00] shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">
                    AI Executive Workforce Briefing
                  </h2>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Scope: {scopeLabel}
                    {isSummaryStale ? ' · Filters updated — refresh summary to reflect current slice' : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={generateExecutiveSummary}
                disabled={aiLoading}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#FF6B00] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#FF8C42] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                {aiLoading
                  ? 'Synthesizing...'
                  : isSummaryStale
                    ? 'Update Summary for Filters'
                    : 'Refresh AI Summary'}
              </button>
            </div>

            {aiLoading && !aiSummary ? (
              <div className="mt-4 space-y-2.5 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-3 w-full rounded bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-3 w-5/6 rounded bg-neutral-200 dark:bg-neutral-800" />
              </div>
            ) : aiError ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-white/80 p-3.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">AI Executive Summary Unavailable</p>
                  <p className="mt-0.5">{aiError}</p>
                </div>
              </div>
            ) : aiSummary ? (
              <div className="mt-4 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                    {aiSummary.headline}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                    {aiSummary.overview}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 border-t border-[#FF6B00]/15 pt-4">
                  <div>
                    <h4 className="text-xs font-bold text-[#171717] dark:text-neutral-200">
                      Key Findings from Dataset
                    </h4>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 list-disc pl-4">
                      {aiSummary.keyFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#171717] dark:text-neutral-200">
                      Supportive Retention Recommendations
                    </h4>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300 list-disc pl-4">
                      {aiSummary.recommendations.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="text-xs italic text-neutral-500 dark:text-neutral-400">
                  {aiSummary.methodNote}
                </p>
              </div>
            ) : null}
          </section>

          {/* Row 1: Historical Trends + Department Attrition */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Historical 90-Day Attrition Trends
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Quarterly 90-day attrition rates across eligible historical snapshot cohorts (bars show snapshot observation counts, not monthly headcounts).
              </p>
              <div className="mt-3">
                <PlotlyChart data={trendData} layout={trendLayout} />
              </div>
            </article>

            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Historical Attrition Rate by Department
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Observed 90-day voluntary resignation rate among eligible historical records per business unit.
              </p>
              <div className="mt-3">
                <PlotlyChart data={deptAttrData} layout={deptAttrLayout} />
              </div>
            </article>
          </div>

          {/* Row 2: Satisfaction vs Attrition + Overtime & Workload Analysis */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Job Satisfaction vs. Historical Attrition
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Strong inverse association between employee satisfaction rating (1–5) and 90-day resignation rate.
              </p>
              <div className="mt-3">
                <PlotlyChart data={satData} layout={satLayout} />
              </div>
            </article>

            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Overtime &amp; Workload Compounding Analysis
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Historical 90-day attrition stratified by monthly overtime brackets and perceived workload score.
              </p>
              <div className="mt-3">
                <PlotlyChart data={otWorkloadData} layout={otWorkloadLayout} />
              </div>
            </article>
          </div>

          {/* Row 3: Retention Factors + Departmental Workforce Distribution */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Employee Retention Factors (Retained vs. Resigned)
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Mean workplace scores normalized to scale % comparing retained vs. resigned historical cohorts.
              </p>
              <div className="mt-3">
                <PlotlyChart data={retentionData} layout={retentionLayout} />
              </div>
            </article>

            <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Current Departmental Workforce Distribution
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Active headcount as of {bundle.referenceDate} segmented by Alberta operating location.
              </p>
              <div className="mt-3">
                <PlotlyChart data={distributionData} layout={distributionLayout} />
              </div>
            </article>
          </div>

          {/* Row 4: Correlation Heat Map */}
          <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                  Workforce Variable Correlation Heat Map
                </h2>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Pearson correlation coefficients (r) across {analytics.eligibleHistoricalCount} eligible historical observations. Correlations indicate statistical association, not direct causation.
                </p>
              </div>
            </div>
            <div className="mt-3">
              <PlotlyChart data={corrData} layout={corrLayout} />
            </div>
          </article>

          {/* Recent Voluntary Resignations (Strictly Separated Record Partition) */}
          <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                  Recent Voluntary Resignations (Last 30 Days)
                </h2>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  Tracked separately from active workforce and historical training records.
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                {analytics.recentExitDetails.length} exit(s) in current filter scope
              </span>
            </div>

            {analytics.recentExitDetails.length === 0 ? (
              <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
                No recent exits match the current filter selection.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                      <th className="py-2.5 pr-4 font-semibold">Record ID</th>
                      <th className="py-2.5 pr-4 font-semibold">Department</th>
                      <th className="py-2.5 pr-4 font-semibold">Job Role</th>
                      <th className="py-2.5 pr-4 font-semibold">Location</th>
                      <th className="py-2.5 pr-4 font-semibold">Exit Date</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Satisfaction</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Mgr Support</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Overtime</th>
                      <th className="py-2.5 font-semibold text-right">Est. Replacement Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                    {analytics.recentExitDetails.map((ex) => (
                      <tr
                        key={ex.Employee_ID}
                        className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                      >
                        <td className="py-2.5 pr-4 font-mono font-medium text-[#171717] dark:text-neutral-200">
                          {ex.Employee_ID}
                        </td>
                        <td className="py-2.5 pr-4 text-neutral-700 dark:text-neutral-300">
                          {ex.Department}
                        </td>
                        <td className="py-2.5 pr-4 text-neutral-700 dark:text-neutral-300">
                          {ex.Job_Role}
                        </td>
                        <td className="py-2.5 pr-4 text-neutral-600 dark:text-neutral-400">
                          {ex.Work_Location}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-neutral-600 dark:text-neutral-400">
                          {ex.Exit_Date ?? '—'}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                          {ex.Job_Satisfaction_Score ?? '—'} / 5
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                          {ex.Manager_Support_Score ?? '—'} / 5
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                          {ex.Overtime_Hours_Last_30_Days ?? '—'} hrs
                        </td>
                        <td className="py-2.5 font-mono text-right font-semibold tabular-nums text-[#FF6B00]">
                          {ex.Estimated_Replacement_Cost_CAD
                            ? formatCAD(ex.Estimated_Replacement_Cost_CAD)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
