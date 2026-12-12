import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Grid,
  Info,
  RotateCcw,
  ShieldCheck,
  Sliders,
  TrendingDown,
  Users,
} from 'lucide-react';
import type { Data, Layout } from 'plotly.js';
import { PlotlyChart } from './PlotlyChart';
import {
  applyWhatIfToWorkforce,
  computeProbabilitySurface,
  computeWorkforceForecast,
} from '../ml/attritionModel';
import {
  DatasetBundle,
  HorizonModelResult,
  TrainedAttritionSuite,
  WhatIfAdjustments,
} from '../types/workforce';
import { formatCAD, formatPct } from '../utils/analytics';

interface PredictiveAnalyticsProps {
  bundle: DatasetBundle;
  suite: TrainedAttritionSuite;
  isDark: boolean;
}

const DEFAULT_WHAT_IF: WhatIfAdjustments = {
  salaryIncreasePct: 0,
  overtimeReductionHrs: 0,
  satisfactionBoost: 0,
  workloadReduction: 0,
  managerSupportBoost: 0,
};

export const PredictiveAnalytics: React.FC<PredictiveAnalyticsProps> = ({
  bundle,
  suite,
  isDark,
}) => {
  const [surfaceMode, setSurfaceMode] = useState<'3d' | '2d'>('3d');
  const [surfaceDept, setSurfaceDept] = useState<string>(suite.representativeProfile.Department);
  const [surfaceShift, setSurfaceShift] = useState<string>(suite.representativeProfile.Shift_Pattern);
  const [whatIf, setWhatIf] = useState<WhatIfAdjustments>(DEFAULT_WHAT_IF);
  const [perfOpen, setPerfOpen] = useState<boolean>(false);
  const [selectedMetricHorizon, setSelectedMetricHorizon] = useState<30 | 60 | 90>(90);

  // Representative profile for 3D surface inference
  const surfaceBaseProfile = useMemo(
    () => ({
      ...suite.representativeProfile,
      Department: bundle.uniqueValues.departments.includes(surfaceDept)
        ? surfaceDept
        : suite.representativeProfile.Department,
      Job_Role:
        bundle.uniqueValues.rolesByDepartment[surfaceDept]?.[0] ??
        suite.representativeProfile.Job_Role,
      Shift_Pattern: bundle.uniqueValues.shiftPatterns.includes(surfaceShift)
        ? surfaceShift
        : suite.representativeProfile.Shift_Pattern,
    }),
    [bundle.uniqueValues, surfaceDept, surfaceShift, suite.representativeProfile]
  );

  // Compute real model-inferred 3D probability surface
  const surfaceGrid = useMemo(
    () => computeProbabilitySurface(suite.model90, surfaceBaseProfile),
    [suite.model90, surfaceBaseProfile]
  );

  // Compute What-If simulated workforce forecast through the real trained 90-day model
  const hasWhatIfChanges =
    whatIf.salaryIncreasePct !== 0 ||
    whatIf.overtimeReductionHrs !== 0 ||
    whatIf.satisfactionBoost !== 0 ||
    whatIf.workloadReduction !== 0 ||
    whatIf.managerSupportBoost !== 0;

  const simulatedForecast90 = useMemo(() => {
    if (!hasWhatIfChanges) return suite.forecast90;
    const adjustedRecords = applyWhatIfToWorkforce(bundle.current, whatIf);
    const salaryScale = 1 + whatIf.salaryIncreasePct / 100;
    return computeWorkforceForecast(suite.model90, adjustedRecords, salaryScale);
  }, [bundle.current, hasWhatIfChanges, suite.forecast90, suite.model90, whatIf]);

  const depDiff = simulatedForecast90.expectedDepartures - suite.forecast90.expectedDepartures;
  const costDiff = simulatedForecast90.expectedCostCAD - suite.forecast90.expectedCostCAD;

  // Chart theming
  const chartText = isDark ? '#D4D4DC' : '#3F3F46';
  const chartMuted = isDark ? '#9CA3AF' : '#71717A';
  const chartGrid = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.08)';
  const hoverBg = isDark ? '#1E1E24' : '#FFFFFF';
  const hoverBorder = isDark ? '#3F3F46' : '#E4E4E7';

  // 1. Forecasted Departmental Attrition & Replacement Cost Chart
  const deptForecastData = useMemo<Data[]>(() => {
    const depts = suite.forecast90.departmentBreakdown;
    return [
      {
        type: 'bar',
        name: 'Expected 90d Departures',
        x: depts.map((d) => d.department),
        y: depts.map((d) => Number(d.expectedDepartures.toFixed(1))),
        marker: { color: '#FF6B00' },
        hovertemplate: '%{x}<br>Expected Departures: %{y:.1f} employees<extra></extra>',
      },
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: 'Est. Replacement Cost (CAD $K)',
        yaxis: 'y2',
        x: depts.map((d) => d.department),
        y: depts.map((d) => Number((d.expectedCostCAD / 1000).toFixed(1))),
        line: { color: '#06B6D4', width: 2.5 },
        marker: { color: '#06B6D4', size: 8 },
        hovertemplate: '%{x}<br>Est. Cost: CAD $%{y:.1f}K<extra></extra>',
      },
    ];
  }, [suite.forecast90.departmentBreakdown]);

  const deptForecastLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 300,
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 12 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 28, r: 58, b: 74, l: 48 },
      legend: { orientation: 'h', y: 1.14, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: { tickangle: -25, gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
      yaxis: {
        title: { text: 'Expected Departures', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis2: {
        title: { text: 'Cost (CAD $K)', font: { size: 11, color: chartMuted } },
        overlaying: 'y',
        side: 'right',
        gridcolor: 'transparent',
        rangemode: 'tozero',
        tickprefix: '$',
        ticksuffix: 'K',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [chartGrid, chartMuted, chartText, hoverBg, hoverBorder]
  );

  // 2. Key Drivers / Model Feature Associations (90-day model)
  const driversData = useMemo<Data[]>(() => {
    const top = suite.model90.groupedImportance.slice(0, 10).reverse();
    return [
      {
        type: 'bar',
        orientation: 'h',
        y: top.map((f) => f.label),
        x: top.map((f) => Number(f.importance.toFixed(3))),
        text: top.map((f) =>
          f.direction === 'increases_risk'
            ? `+${f.importance.toFixed(2)} (Higher risk)`
            : f.direction === 'reduces_risk'
              ? `−${f.importance.toFixed(2)} (Protective)`
              : `${f.importance.toFixed(2)} (Category)`
        ),
        textposition: 'outside',
        cliponaxis: false,
        marker: {
          color: top.map((f) =>
            f.direction === 'increases_risk'
              ? '#FF6B00'
              : f.direction === 'reduces_risk'
                ? '#10B981'
                : '#8B5CF6'
          ),
        },
        hovertemplate:
          '%{y}<br>Standardized Log-Odds Magnitude: %{x:.3f}<extra></extra>',
      },
    ];
  }, [suite.model90.groupedImportance]);

  const driversLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 300,
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 12 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 10, r: 125, b: 36, l: 135 },
      xaxis: {
        title: { text: '|Standardized Coefficient|', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis: { gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
    }),
    [chartGrid, chartMuted, chartText, hoverBg, hoverBorder]
  );

  // 3. Interactive 3D Surface & 2D Alternative
  const riskColorscale: [number, string][] = [
    [0.0, '#10B981'],
    [0.35, '#EAB308'],
    [0.68, '#FF6B00'],
    [1.0, '#DC2626'],
  ];

  const surface3dData = useMemo<Data[]>(
    () => [
      {
        type: 'surface',
        x: surfaceGrid.overtimeAxis,
        y: surfaceGrid.satisfactionAxis,
        z: surfaceGrid.zProbabilities,
        colorscale: riskColorscale,
        cmin: 0,
        cmax: 85,
        contours: {
          z: {
            show: true,
            usecolormap: true,
            highlightcolor: '#FFFFFF',
            project: { z: true },
          },
        },
        hovertemplate:
          'Monthly Overtime: %{x} hrs<br>Job Satisfaction: %{y:.2f} / 5<br>90d Attrition Prob: %{z:.1f}%<extra></extra>',
        colorbar: {
          title: { text: '90d Prob (%)', font: { size: 11, color: chartMuted } },
          ticksuffix: '%',
          thickness: 14,
          tickfont: { size: 10, color: chartMuted },
        },
      } as Data,
    ],
    [chartMuted, surfaceGrid]
  );

  const surface3dLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 460,
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 11 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 10, r: 10, b: 10, l: 10 },
      scene: {
        bgcolor: 'rgba(0,0,0,0)',
        xaxis: {
          title: { text: 'Monthly Overtime (Hrs)' },
          gridcolor: chartGrid,
          zerolinecolor: chartGrid,
          backgroundcolor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
          showbackground: true,
          color: chartText,
        },
        yaxis: {
          title: { text: 'Job Satisfaction (1–5)' },
          gridcolor: chartGrid,
          zerolinecolor: chartGrid,
          backgroundcolor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
          showbackground: true,
          color: chartText,
        },
        zaxis: {
          title: { text: '90d Attrition Prob (%)' },
          range: [0, 100],
          gridcolor: chartGrid,
          zerolinecolor: chartGrid,
          backgroundcolor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
          showbackground: true,
          color: chartText,
        },
        camera: {
          eye: { x: 1.55, y: -1.65, z: 1.05 },
        },
      },
    }),
    [chartGrid, chartText, hoverBg, hoverBorder, isDark]
  );

  const surface2dData = useMemo<Data[]>(
    () => [
      {
        type: 'contour',
        x: surfaceGrid.overtimeAxis,
        y: surfaceGrid.satisfactionAxis,
        z: surfaceGrid.zProbabilities,
        colorscale: riskColorscale,
        zmin: 0,
        zmax: 85,
        contours: {
          coloring: 'heatmap',
          showlabels: true,
          labelfont: { size: 10, color: '#FFFFFF', family: 'JetBrains Mono, monospace' },
        },
        hovertemplate:
          'Monthly Overtime: %{x} hrs<br>Job Satisfaction: %{y:.2f} / 5<br>90d Attrition Prob: %{z:.1f}%<extra></extra>',
        colorbar: {
          title: { text: '90d Prob (%)', font: { size: 11, color: chartMuted } },
          ticksuffix: '%',
          thickness: 14,
          tickfont: { size: 10, color: chartMuted },
        },
      } as Data,
    ],
    [chartMuted, surfaceGrid]
  );

  const surface2dLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 460,
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 12 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 18, r: 24, b: 56, l: 64 },
      xaxis: {
        title: { text: 'Monthly Overtime Hours (Last 30 Days)', font: { size: 12, color: chartText } },
        gridcolor: chartGrid,
        tickfont: { size: 11, color: chartMuted },
      },
      yaxis: {
        title: { text: 'Job Satisfaction Score (1–5)', font: { size: 12, color: chartText } },
        gridcolor: chartGrid,
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [chartGrid, chartMuted, chartText, hoverBg, hoverBorder]
  );

  // 4. What-If Departmental Comparison Chart
  const whatIfDeptData = useMemo<Data[]>(() => {
    const baseDepts = suite.forecast90.departmentBreakdown;
    const simMap = new Map(
      simulatedForecast90.departmentBreakdown.map((d) => [d.department, d.expectedDepartures])
    );
    return [
      {
        type: 'bar',
        name: 'Baseline Forecast',
        x: baseDepts.map((d) => d.department),
        y: baseDepts.map((d) => Number(d.expectedDepartures.toFixed(1))),
        marker: { color: isDark ? '#52525B' : '#A1A1AA' },
        hovertemplate: '%{x}<br>Baseline: %{y:.1f} expected departures<extra></extra>',
      },
      {
        type: 'bar',
        name: 'Simulated Scenario',
        x: baseDepts.map((d) => d.department),
        y: baseDepts.map((d) => Number((simMap.get(d.department) ?? 0).toFixed(1))),
        marker: { color: '#FF6B00' },
        hovertemplate: '%{x}<br>Simulated: %{y:.1f} expected departures<extra></extra>',
      },
    ];
  }, [isDark, simulatedForecast90.departmentBreakdown, suite.forecast90.departmentBreakdown]);

  const whatIfDeptLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 260,
      barmode: 'group',
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 11 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 24, r: 16, b: 68, l: 44 },
      legend: { orientation: 'h', y: 1.15, x: 0, font: { size: 11, color: chartMuted } },
      xaxis: { tickangle: -25, gridcolor: 'transparent', tickfont: { size: 11, color: chartText } },
      yaxis: {
        title: { text: 'Expected Exits', font: { size: 11, color: chartMuted } },
        gridcolor: chartGrid,
        rangemode: 'tozero',
        tickfont: { size: 11, color: chartMuted },
      },
    }),
    [chartGrid, chartMuted, chartText, hoverBg, hoverBorder]
  );

  // Active model for collapsible metrics panel
  const activeHorizonModel: HorizonModelResult =
    selectedMetricHorizon === 30
      ? suite.model30
      : selectedMetricHorizon === 60
        ? suite.model60
        : suite.model90;

  const rocData = useMemo<Data[]>(() => {
    const curve = activeHorizonModel.metrics?.rocCurve ?? [];
    return [
      {
        type: 'scatter',
        mode: 'lines',
        name: `${selectedMetricHorizon}d Model (AUC = ${(
          activeHorizonModel.metrics?.rocAuc ?? 0
        ).toFixed(3)})`,
        x: curve.map((p) => p.fpr),
        y: curve.map((p) => p.tpr),
        line: { color: '#FF6B00', width: 2.5 },
        fill: 'tozeroy',
        fillcolor: 'rgba(255, 107, 0, 0.12)',
        hovertemplate: 'FPR: %{x:.2f}<br>TPR: %{y:.2f}<extra></extra>',
      },
      {
        type: 'scatter',
        mode: 'lines',
        name: 'Random Baseline (0.50)',
        x: [0, 1],
        y: [0, 1],
        line: { color: chartMuted, width: 1.5, dash: 'dash' },
        hoverinfo: 'skip',
      },
    ];
  }, [activeHorizonModel.metrics, chartMuted, selectedMetricHorizon]);

  const rocLayout = useMemo<Partial<Layout>>(
    () => ({
      height: 220,
      font: { family: 'DM Sans, system-ui, sans-serif', color: chartText, size: 11 },
      hoverlabel: { bgcolor: hoverBg, bordercolor: hoverBorder, font: { color: chartText } },
      margin: { t: 10, r: 16, b: 42, l: 48 },
      legend: { x: 0.35, y: 0.08, font: { size: 10, color: chartMuted } },
      xaxis: {
        title: { text: 'False Positive Rate', font: { size: 11, color: chartMuted } },
        range: [0, 1],
        gridcolor: chartGrid,
        tickfont: { size: 10, color: chartMuted },
      },
      yaxis: {
        title: { text: 'True Positive Rate', font: { size: 11, color: chartMuted } },
        range: [0, 1],
        gridcolor: chartGrid,
        tickfont: { size: 10, color: chartMuted },
      },
    }),
    [chartGrid, chartMuted, chartText, hoverBg, hoverBorder]
  );

  const horizonForecastCards = [
    {
      title: '30-Day Attrition Forecast',
      horizon: 30 as const,
      forecast: suite.forecast30,
      model: suite.model30,
      accent: 'text-[#F59E0B]',
    },
    {
      title: '60-Day Attrition Forecast',
      horizon: 60 as const,
      forecast: suite.forecast60,
      model: suite.model60,
      accent: 'text-[#FF8C42]',
    },
    {
      title: '90-Day Attrition Forecast',
      horizon: 90 as const,
      forecast: suite.forecast90,
      model: suite.model90,
      accent: 'text-[#FF6B00]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171717] dark:text-[#F5F5F7] text-balance">
            Predictive Attrition Analytics
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            How many more employees are likely to leave? Forecasted across{' '}
            <span className="font-mono font-medium text-[#171717] dark:text-neutral-200">
              {bundle.current.length}
            </span>{' '}
            active employees using L2-regularized Logistic Regression trained on chronological historical cohorts.
          </p>
        </div>
        <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
          Ref: {suite.referenceDate} · Out-of-time 80/20 split
        </div>
      </div>

      {/* 30 / 60 / 90-Day Forecast Cards */}
      <section
        aria-label="Multi-Horizon Attrition Forecasts"
        className="grid grid-cols-1 gap-4 lg:grid-cols-3"
      >
        {horizonForecastCards.map(({ title, forecast, model, accent }) => (
          <div
            key={title}
            className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">{title}</h2>
              <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                {model.supported
                  ? `ROC-AUC ${(model.metrics?.rocAuc ?? 0).toFixed(2)}`
                  : 'Unsupported'}
              </span>
            </div>

            {!forecast.supported ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                <p className="font-semibold">Forecast unavailable for this horizon</p>
                <p className="mt-1">{forecast.unsupportedReason}</p>
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      Expected Departures
                    </div>
                    <div className={`mt-1 font-mono text-3xl font-bold tabular-nums ${accent}`}>
                      {forecast.expectedDepartures.toFixed(1)}
                    </div>
                    <div className="mt-1 text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                      95% CI: {forecast.departuresCiLow.toFixed(1)}–{forecast.departuresCiHigh.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      Est. Replacement Cost
                    </div>
                    <div className="mt-1 font-mono text-xl font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                      {formatCAD(forecast.expectedCostCAD)}
                    </div>
                    <div className="mt-1 text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                      {formatCAD(forecast.costCiLow)}–{formatCAD(forecast.costCiHigh)}
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400 tabular-nums">
                  <span>Mean risk across active staff</span>
                  <span className="font-mono font-semibold text-[#171717] dark:text-neutral-200">
                    {formatPct(forecast.meanProbability)}
                  </span>
                </div>
              </>
            )}
          </div>
        ))}
      </section>

      {/* Departmental Forecast & Key Factors */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
          <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
            Forecasted Departmental Attrition &amp; Financial Exposure (90d)
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Sum of predicted 90-day resignation probabilities and probability-weighted CAD replacement cost per department.
          </p>
          <div className="mt-3">
            <PlotlyChart data={deptForecastData} layout={deptForecastLayout} />
          </div>
        </article>

        <article className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
          <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
            Key Factors Associated with 90-Day Attrition
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Standardized log-odds feature importance from the trained classifier (Orange = risk factor, Emerald = protective factor, Purple = categorical).
          </p>
          <div className="mt-3">
            <PlotlyChart data={driversData} layout={driversLayout} />
          </div>
        </article>
      </div>

      {/* Departmental Forecast Table */}
      <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
            Departmental 90-Day Exposure Breakdown
          </h2>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            All figures aggregated from individual active-employee model probabilities
          </span>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <th className="py-2.5 pr-4 font-semibold">Department</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Active Headcount</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Expected 90d Exits</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Forecast Attrition Rate</th>
                <th className="py-2.5 font-semibold text-right">Est. Replacement Cost (CAD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
              {suite.forecast90.departmentBreakdown.map((row) => (
                <tr
                  key={row.department}
                  className="hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                >
                  <td className="py-2.5 pr-4 font-medium text-[#171717] dark:text-neutral-200">
                    {row.department}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                    {row.headcount}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-right font-semibold tabular-nums text-[#FF6B00]">
                    {row.expectedDepartures.toFixed(1)}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-right tabular-nums text-neutral-700 dark:text-neutral-300">
                    {formatPct(row.expectedRate)}
                  </td>
                  <td className="py-2.5 font-mono text-right font-semibold tabular-nums text-[#171717] dark:text-neutral-100">
                    {formatCAD(row.expectedCostCAD)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive 3D Attrition Probability Surface + 2D Alternative */}
      <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
              Interactive 3D Attrition Probability Surface
            </h2>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Live model inference across Monthly Overtime (X) × Job Satisfaction (Y) → 90-Day Attrition Probability (Z). Drag to rotate, scroll to zoom.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Representative Department for 3D Surface"
              value={surfaceBaseProfile.Department}
              onChange={(e) => setSurfaceDept(e.target.value)}
              className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
            >
              {bundle.uniqueValues.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              aria-label="Representative Shift for 3D Surface"
              value={surfaceBaseProfile.Shift_Pattern}
              onChange={(e) => setSurfaceShift(e.target.value)}
              className="h-9 rounded-lg border border-neutral-200 bg-[#F8F9FC] px-3 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
            >
              {bundle.uniqueValues.shiftPatterns.map((s) => (
                <option key={s} value={s}>
                  {s} Shift
                </option>
              ))}
            </select>

            <div className="inline-flex items-center rounded-lg bg-neutral-100 p-1 dark:bg-[#1E1E24]">
              <button
                type="button"
                onClick={() => setSurfaceMode('3d')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  surfaceMode === '3d'
                    ? 'bg-white text-[#FF6B00] shadow-sm dark:bg-[#2A2A32]'
                    : 'text-neutral-600 hover:text-[#171717] dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                3D Surface
              </button>
              <button
                type="button"
                onClick={() => setSurfaceMode('2d')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  surfaceMode === '2d'
                    ? 'bg-white text-[#FF6B00] shadow-sm dark:bg-[#2A2A32]'
                    : 'text-neutral-600 hover:text-[#171717] dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
                2D Contour
              </button>
            </div>
          </div>
        </div>

        <div className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          Representative hypothetical profile held constant: {surfaceBaseProfile.Department} ·{' '}
          {surfaceBaseProfile.Job_Role} · {surfaceBaseProfile.Work_Location} ·{' '}
          {surfaceBaseProfile.Shift_Pattern} Shift · Salary{' '}
          <span className="font-mono">{formatCAD(surfaceBaseProfile.Annual_Salary_CAD)}</span> ·
          Workload {surfaceBaseProfile.Workload_Score}/5 · Mgr Support{' '}
          {surfaceBaseProfile.Manager_Support_Score}/5 · Engagement{' '}
          {surfaceBaseProfile.Engagement_Score}/100
        </div>

        <div className="mt-3">
          {surfaceMode === '3d' ? (
            <PlotlyChart data={surface3dData} layout={surface3dLayout} />
          ) : (
            <PlotlyChart data={surface2dData} layout={surface2dLayout} />
          )}
        </div>
      </section>

      {/* What-If Workforce Scenario Analysis */}
      <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Sliders className="h-5 w-5 text-[#FF6B00] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Workforce What-If Retention Scenario Analysis
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Adjust supportive workplace levers to re-run the trained 90-day model across all{' '}
                {bundle.current.length} active employees.
              </p>
            </div>
          </div>

          {hasWhatIfChanges && (
            <button
              type="button"
              onClick={() => setWhatIf(DEFAULT_WHAT_IF)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-700 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-700 dark:text-neutral-300 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Scenario
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Sliders */}
          <div className="space-y-4 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="wi-salary" className="font-medium text-neutral-700 dark:text-neutral-300">
                  Annual Salary Increase
                </label>
                <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                  +{whatIf.salaryIncreasePct}%
                </span>
              </div>
              <input
                id="wi-salary"
                type="range"
                min={0}
                max={20}
                step={1}
                value={whatIf.salaryIncreasePct}
                onChange={(e) =>
                  setWhatIf((p) => ({ ...p, salaryIncreasePct: Number(e.target.value) }))
                }
                className="forge-slider mt-2 w-full"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="wi-overtime" className="font-medium text-neutral-700 dark:text-neutral-300">
                  Monthly Overtime Reduction
                </label>
                <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                  −{whatIf.overtimeReductionHrs} hrs/mo
                </span>
              </div>
              <input
                id="wi-overtime"
                type="range"
                min={0}
                max={20}
                step={1}
                value={whatIf.overtimeReductionHrs}
                onChange={(e) =>
                  setWhatIf((p) => ({ ...p, overtimeReductionHrs: Number(e.target.value) }))
                }
                className="forge-slider mt-2 w-full"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="wi-satisfaction" className="font-medium text-neutral-700 dark:text-neutral-300">
                  Job Satisfaction Improvement
                </label>
                <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                  +{whatIf.satisfactionBoost.toFixed(1)} pts
                </span>
              </div>
              <input
                id="wi-satisfaction"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.satisfactionBoost}
                onChange={(e) =>
                  setWhatIf((p) => ({ ...p, satisfactionBoost: Number(e.target.value) }))
                }
                className="forge-slider mt-2 w-full"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="wi-workload" className="font-medium text-neutral-700 dark:text-neutral-300">
                  Workload Score Reduction
                </label>
                <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                  −{whatIf.workloadReduction.toFixed(1)} pts
                </span>
              </div>
              <input
                id="wi-workload"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.workloadReduction}
                onChange={(e) =>
                  setWhatIf((p) => ({ ...p, workloadReduction: Number(e.target.value) }))
                }
                className="forge-slider mt-2 w-full"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="wi-mgr" className="font-medium text-neutral-700 dark:text-neutral-300">
                  Management Support Improvement
                </label>
                <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                  +{whatIf.managerSupportBoost.toFixed(1)} pts
                </span>
              </div>
              <input
                id="wi-mgr"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={whatIf.managerSupportBoost}
                onChange={(e) =>
                  setWhatIf((p) => ({ ...p, managerSupportBoost: Number(e.target.value) }))
                }
                className="forge-slider mt-2 w-full"
              />
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-[#F8F9FC] p-3 text-xs text-neutral-600 dark:bg-[#1E1E24] dark:text-neutral-400">
              <Info className="h-4 w-4 text-[#FF6B00] shrink-0 mt-0.5" />
              <span>
                <strong>Model-based scenario estimate, not a guaranteed causal effect.</strong>{' '}
                Scores are bounded to valid survey ranges (1–5) and overtime ≥ 0 hrs. When salary increases, per-employee replacement cost scales proportionally (45% of salary).
              </span>
            </div>
          </div>

          {/* Comparison Results */}
          <div className="space-y-4 lg:col-span-7">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-neutral-200 bg-[#F8F9FC] p-4 dark:border-neutral-800 dark:bg-[#1E1E24]">
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>Expected 90d Departures</span>
                  <Users className="h-3.5 w-3.5 text-[#FF6B00]" />
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="font-mono text-2xl font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                    {simulatedForecast90.expectedDepartures.toFixed(1)}
                  </span>
                  <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                    vs. {suite.forecast90.expectedDepartures.toFixed(1)} baseline
                  </span>
                </div>
                <div
                  className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
                    depDiff < -0.05
                      ? 'text-[#10B981]'
                      : depDiff > 0.05
                        ? 'text-[#DC2626]'
                        : 'text-neutral-500'
                  }`}
                >
                  {depDiff <= 0 ? '' : '+'}
                  {depDiff.toFixed(1)} employees ({depDiff <= 0 ? 'projected reduction' : 'projected increase'})
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200 bg-[#F8F9FC] p-4 dark:border-neutral-800 dark:bg-[#1E1E24]">
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span>Est. 90d Replacement Exposure</span>
                  <DollarSign className="h-3.5 w-3.5 text-[#06B6D4]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2.5 flex-wrap">
                  <span className="font-mono text-2xl font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                    {formatCAD(simulatedForecast90.expectedCostCAD)}
                  </span>
                  <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                    vs. {formatCAD(suite.forecast90.expectedCostCAD)}
                  </span>
                </div>
                <div
                  className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
                    costDiff < -100
                      ? 'text-[#10B981]'
                      : costDiff > 100
                        ? 'text-[#DC2626]'
                        : 'text-neutral-500'
                  }`}
                >
                  {costDiff <= 0 ? '−' : '+'}
                  {formatCAD(Math.abs(costDiff))} ({costDiff <= 0 ? 'exposure reduction' : 'exposure increase'})
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
              <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Baseline vs. Simulated Expected Departures by Department
              </div>
              <PlotlyChart data={whatIfDeptData} layout={whatIfDeptLayout} />
            </div>
          </div>
        </div>
      </section>

      {/* Collapsible Compact Model Performance & Governance Section */}
      <section className="rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#16161A]">
        <button
          type="button"
          onClick={() => setPerfOpen((v) => !v)}
          aria-expanded={perfOpen}
          className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 rounded-xl"
        >
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-[#FF6B00]" />
            <div>
              <span className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">
                Model Performance, Validation &amp; Governance
              </span>
              <span className="ml-3 hidden sm:inline font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                90d ROC-AUC {(suite.model90.metrics?.rocAuc ?? 0).toFixed(3)} · Accuracy{' '}
                {formatPct(suite.model90.metrics?.accuracy ?? 0)} · F1{' '}
                {formatPct(suite.model90.metrics?.f1 ?? 0)}
              </span>
            </div>
          </div>
          {perfOpen ? (
            <ChevronUp className="h-4 w-4 text-neutral-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-neutral-500" />
          )}
        </button>

        {perfOpen && (
          <div className="border-t border-neutral-200 px-5 py-5 dark:border-neutral-800 space-y-5">
            {/* Horizon switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center rounded-lg bg-neutral-100 p-1 dark:bg-[#1E1E24]">
                {([90, 60, 30] as const).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setSelectedMetricHorizon(h)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      selectedMetricHorizon === h
                        ? 'bg-white text-[#FF6B00] shadow-sm dark:bg-[#2A2A32]'
                        : 'text-neutral-600 hover:text-[#171717] dark:text-neutral-400 dark:hover:text-neutral-100'
                    }`}
                  >
                    {h}-Day Model
                  </button>
                ))}
              </div>
              {activeHorizonModel.metrics && (
                <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                  Train ({activeHorizonModel.metrics.trainSize}):{' '}
                  {activeHorizonModel.metrics.trainDateRange[0]} to{' '}
                  {activeHorizonModel.metrics.trainDateRange[1]} · Test (
                  {activeHorizonModel.metrics.testSize}):{' '}
                  {activeHorizonModel.metrics.testDateRange[0]} to{' '}
                  {activeHorizonModel.metrics.testDateRange[1]}
                </div>
              )}
            </div>

            {!activeHorizonModel.supported || !activeHorizonModel.metrics ? (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {activeHorizonModel.unsupportedReason}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7 space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      { label: 'Accuracy', val: formatPct(activeHorizonModel.metrics.accuracy) },
                      { label: 'Precision', val: formatPct(activeHorizonModel.metrics.precision) },
                      { label: 'Recall', val: formatPct(activeHorizonModel.metrics.recall) },
                      { label: 'F1 Score', val: formatPct(activeHorizonModel.metrics.f1) },
                      { label: 'ROC-AUC', val: activeHorizonModel.metrics.rocAuc.toFixed(3) },
                    ].map((m) => (
                      <div
                        key={m.label}
                        className="rounded-lg border border-neutral-200 bg-[#F8F9FC] p-3 dark:border-neutral-800 dark:bg-[#1E1E24]"
                      >
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">
                          {m.label}
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                          {m.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="font-semibold text-[#171717] dark:text-neutral-200">
                        Held-Out Test Confusion Matrix (Cutoff ≥{' '}
                        {activeHorizonModel.metrics.decisionThreshold.toFixed(2)})
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 font-mono tabular-nums">
                        <div className="rounded bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">
                          TN: {activeHorizonModel.metrics.confusionMatrix.tn}
                        </div>
                        <div className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">
                          FP: {activeHorizonModel.metrics.confusionMatrix.fp}
                        </div>
                        <div className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">
                          FN: {activeHorizonModel.metrics.confusionMatrix.fn}
                        </div>
                        <div className="rounded bg-[#FF6B00]/15 px-2.5 py-1.5 text-[#FF6B00]">
                          TP: {activeHorizonModel.metrics.confusionMatrix.tp}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800 space-y-1.5 text-neutral-600 dark:text-neutral-400">
                      <div className="font-semibold text-[#171717] dark:text-neutral-200">
                        Calibration &amp; Preprocessing Rigor
                      </div>
                      <p>
                        Brier Score:{' '}
                        <span className="font-mono font-semibold text-[#171717] dark:text-neutral-200">
                          {activeHorizonModel.metrics.brierScore.toFixed(3)}
                        </span>
                      </p>
                      <p>
                        Median/mode imputation, one-hot encoding, and z-score standardization fitted strictly on chronological training data.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
                  <div className="text-xs font-semibold text-[#171717] dark:text-neutral-200 mb-1">
                    Out-of-Time ROC Curve ({selectedMetricHorizon}-Day Horizon)
                  </div>
                  <PlotlyChart data={rocData} layout={rocLayout} />
                </div>
              </div>
            )}

            {/* Governance: Excluded Features & Limitations */}
            <div className="grid grid-cols-1 gap-4 border-t border-neutral-200 pt-4 dark:border-neutral-800 md:grid-cols-2 text-xs">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-[#171717] dark:text-neutral-200">
                  <ShieldCheck className="h-4 w-4 text-[#10B981]" />
                  Excluded Fields (Zero Leakage &amp; Fairness)
                </div>
                <ul className="mt-2 space-y-1 text-neutral-600 dark:text-neutral-400 list-disc pl-4">
                  {suite.excludedFeatures.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-[#171717] dark:text-neutral-200">
                  <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
                  Key Model Limitations
                </div>
                <ul className="mt-2 space-y-1 text-neutral-600 dark:text-neutral-400 list-disc pl-4">
                  {suite.modelLimitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
