import { daysBetween, isValidIsoDate } from '../data/csvLoader';
import { computeWorkforceForecast } from '../ml/attritionModel';
import {
  DashboardFilters,
  DatasetBundle,
  EmployeeRecord,
  TrainedAttritionSuite,
  WorkforceForecast,
} from '../types/workforce';

export function applyDashboardFilters(
  records: EmployeeRecord[],
  filters: DashboardFilters
): EmployeeRecord[] {
  return records.filter((r) => {
    if (filters.department !== 'All' && r.Department !== filters.department) return false;
    if (filters.jobRole !== 'All' && r.Job_Role !== filters.jobRole) return false;
    if (filters.workLocation !== 'All' && r.Work_Location !== filters.workLocation) return false;
    if (filters.shiftPattern !== 'All' && r.Shift_Pattern !== filters.shiftPattern) return false;
    return true;
  });
}

function mean(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((s, v) => s + v, 0) / nums.length;
}

function pearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-12 ? num / denom : 0;
}

function toQuarterLabel(isoDate: string): string {
  const [y, mStr] = isoDate.split('-');
  const m = Number(mStr);
  const q = Math.ceil(m / 3);
  return `${y} Q${q}`;
}

export interface ExecutiveAnalytics {
  activeCount: number;
  recentExitCount: number;
  recentExitDetails: EmployeeRecord[];
  eligibleHistoricalCount: number;
  historicalAttritionCount: number;
  historicalAttritionRate: number;
  avgSatisfaction: number;
  avgMonthlyOvertime: number;
  avgWorkload: number;
  avgManagerSupport: number;
  forecast90: WorkforceForecast;
  quarterlyTrends: {
    quarter: string;
    observations: number;
    exits: number;
    attritionRate: number;
  }[];
  departmentAttrition: {
    department: string;
    observations: number;
    exits: number;
    attritionRate: number;
  }[];
  satisfactionVsAttrition: {
    score: number;
    label: string;
    observations: number;
    exits: number;
    attritionRate: number;
  }[];
  overtimeWorkloadMatrix: {
    overtimeBucket: string;
    workloadTier: string;
    observations: number;
    attritionRate: number;
  }[];
  retentionFactorComparison: {
    factor: string;
    retainedMean: number;
    resignedMean: number;
    unit: string;
    retainedNorm: number; // 0-100 scale for unified comparison
    resignedNorm: number;
    differenceText: string;
  }[];
  departmentDistribution: {
    department: string;
    total: number;
    byLocation: Record<string, number>;
  }[];
  correlationMatrix: {
    labels: string[];
    values: number[][];
    attritionCorrelations: { label: string; r: number }[];
  };
}

export function computeExecutiveAnalytics(
  bundle: DatasetBundle,
  suite: TrainedAttritionSuite,
  filters: DashboardFilters
): ExecutiveAnalytics {
  const filteredCurrent = applyDashboardFilters(bundle.current, filters);
  const filteredRecent = applyDashboardFilters(bundle.recentExits, filters);
  const filteredHistAll = applyDashboardFilters(bundle.historical, filters);

  // Eligible historical records for 90-day attrition rate (>= 90 days before referenceDate)
  const eligibleHist = filteredHistAll.filter(
    (r) =>
      isValidIsoDate(r.Snapshot_Date) &&
      daysBetween(r.Snapshot_Date, bundle.referenceDate) >= 90 &&
      (r.Attrition_Within_90_Days === 0 || r.Attrition_Within_90_Days === 1)
  );

  const histExits = eligibleHist.filter((r) => r.Attrition_Within_90_Days === 1).length;
  const histRate = eligibleHist.length > 0 ? histExits / eligibleHist.length : 0;

  const currentSat = filteredCurrent
    .map((r) => r.Job_Satisfaction_Score)
    .filter((v): v is number => v !== null);
  const currentOt = filteredCurrent
    .map((r) => r.Overtime_Hours_Last_30_Days)
    .filter((v): v is number => v !== null);
  const currentWork = filteredCurrent
    .map((r) => r.Workload_Score)
    .filter((v): v is number => v !== null);
  const currentMgr = filteredCurrent
    .map((r) => r.Manager_Support_Score)
    .filter((v): v is number => v !== null);

  const forecast90 = computeWorkforceForecast(suite.model90, filteredCurrent);

  // 1. Quarterly historical trends (snapshot cohorts — NOT monthly headcount)
  const qMap = new Map<string, { obs: number; exits: number }>();
  for (const r of eligibleHist) {
    const q = toQuarterLabel(r.Snapshot_Date);
    const cur = qMap.get(q) ?? { obs: 0, exits: 0 };
    cur.obs += 1;
    if (r.Attrition_Within_90_Days === 1) cur.exits += 1;
    qMap.set(q, cur);
  }
  const quarterlyTrends = Array.from(qMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([quarter, v]) => ({
      quarter,
      observations: v.obs,
      exits: v.exits,
      attritionRate: v.obs > 0 ? (v.exits / v.obs) * 100 : 0,
    }));

  // 2. Attrition rate by department
  const deptMap = new Map<string, { obs: number; exits: number }>();
  for (const r of eligibleHist) {
    const cur = deptMap.get(r.Department) ?? { obs: 0, exits: 0 };
    cur.obs += 1;
    if (r.Attrition_Within_90_Days === 1) cur.exits += 1;
    deptMap.set(r.Department, cur);
  }
  const departmentAttrition = Array.from(deptMap.entries())
    .map(([department, v]) => ({
      department,
      observations: v.obs,
      exits: v.exits,
      attritionRate: v.obs > 0 ? (v.exits / v.obs) * 100 : 0,
    }))
    .sort((a, b) => b.attritionRate - a.attritionRate);

  // 3. Job satisfaction vs historical attrition
  const satLabels: Record<number, string> = {
    1: '1 · Very Low',
    2: '2 · Low',
    3: '3 · Neutral',
    4: '4 · High',
    5: '5 · Very High',
  };
  const satisfactionVsAttrition = [1, 2, 3, 4, 5].map((score) => {
    const matching = eligibleHist.filter((r) => Math.round(r.Job_Satisfaction_Score ?? -1) === score);
    const exits = matching.filter((r) => r.Attrition_Within_90_Days === 1).length;
    return {
      score,
      label: satLabels[score],
      observations: matching.length,
      exits,
      attritionRate: matching.length > 0 ? (exits / matching.length) * 100 : 0,
    };
  });

  // 4. Overtime x Workload breakdown
  const otBuckets = [
    { label: 'Low (0–10 hrs)', test: (v: number) => v <= 10 },
    { label: 'Moderate (11–20 hrs)', test: (v: number) => v > 10 && v <= 20 },
    { label: 'High (21–30+ hrs)', test: (v: number) => v > 20 },
  ];
  const wlTiers = [
    { label: 'Manageable (1–2)', test: (v: number) => v <= 2 },
    { label: 'Moderate (3)', test: (v: number) => v === 3 },
    { label: 'Heavy (4–5)', test: (v: number) => v >= 4 },
  ];
  const overtimeWorkloadMatrix: ExecutiveAnalytics['overtimeWorkloadMatrix'] = [];
  for (const ot of otBuckets) {
    for (const wl of wlTiers) {
      const matching = eligibleHist.filter(
        (r) =>
          r.Overtime_Hours_Last_30_Days !== null &&
          r.Workload_Score !== null &&
          ot.test(r.Overtime_Hours_Last_30_Days) &&
          wl.test(r.Workload_Score)
      );
      const exits = matching.filter((r) => r.Attrition_Within_90_Days === 1).length;
      overtimeWorkloadMatrix.push({
        overtimeBucket: ot.label,
        workloadTier: wl.label,
        observations: matching.length,
        attritionRate: matching.length > 0 ? (exits / matching.length) * 100 : 0,
      });
    }
  }

  // 5. Retention factors: Retained vs Resigned comparison
  const retained = eligibleHist.filter((r) => r.Attrition_Within_90_Days === 0);
  const resigned = eligibleHist.filter((r) => r.Attrition_Within_90_Days === 1);

  const factorSpecs: {
    label: string;
    key: keyof EmployeeRecord;
    unit: string;
    maxScale: number;
  }[] = [
    { label: 'Job Satisfaction', key: 'Job_Satisfaction_Score', unit: '/5', maxScale: 5 },
    { label: 'Engagement Score', key: 'Engagement_Score', unit: '/100', maxScale: 100 },
    { label: 'Manager Support', key: 'Manager_Support_Score', unit: '/5', maxScale: 5 },
    { label: 'Work-Life Balance', key: 'Work_Life_Balance_Score', unit: '/5', maxScale: 5 },
    { label: 'Workload Score', key: 'Workload_Score', unit: '/5', maxScale: 5 },
    { label: 'Monthly Overtime', key: 'Overtime_Hours_Last_30_Days', unit: ' hrs', maxScale: 30 },
  ];

  const retentionFactorComparison = factorSpecs.map((spec) => {
    const rVals = retained
      .map((r) => r[spec.key])
      .filter((v): v is number => typeof v === 'number');
    const lVals = resigned
      .map((r) => r[spec.key])
      .filter((v): v is number => typeof v === 'number');
    const rMean = mean(rVals);
    const lMean = mean(lVals);
    const diff = rMean - lMean;
    return {
      factor: spec.label,
      retainedMean: rMean,
      resignedMean: lMean,
      unit: spec.unit,
      retainedNorm: (rMean / spec.maxScale) * 100,
      resignedNorm: (lMean / spec.maxScale) * 100,
      differenceText: `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}${spec.unit}`,
    };
  });

  // 6. Departmental workforce distribution (current active employees)
  const distMap = new Map<string, { total: number; byLocation: Record<string, number> }>();
  for (const r of filteredCurrent) {
    const entry = distMap.get(r.Department) ?? { total: 0, byLocation: {} };
    entry.total += 1;
    entry.byLocation[r.Work_Location] = (entry.byLocation[r.Work_Location] ?? 0) + 1;
    distMap.set(r.Department, entry);
  }
  const departmentDistribution = Array.from(distMap.entries())
    .map(([department, v]) => ({ department, ...v }))
    .sort((a, b) => b.total - a.total);

  // 7. Correlation heat map across historical eligible records
  const corrFields: { key: keyof EmployeeRecord; label: string }[] = [
    { key: 'Overtime_Hours_Last_30_Days', label: 'Overtime' },
    { key: 'Workload_Score', label: 'Workload' },
    { key: 'Job_Satisfaction_Score', label: 'Satisfaction' },
    { key: 'Work_Life_Balance_Score', label: 'Work-Life' },
    { key: 'Manager_Support_Score', label: 'Mgr Support' },
    { key: 'Engagement_Score', label: 'Engagement' },
    { key: 'Annual_Salary_CAD', label: 'Salary' },
    { key: 'Tenure_Months', label: 'Tenure' },
    { key: 'Months_Since_Last_Promotion', label: 'Promo Gap' },
    { key: 'Absence_Days_Last_90_Days', label: 'Absences' },
    { key: 'Attrition_Within_90_Days', label: '90d Attrition' },
  ];

  const labels = corrFields.map((f) => f.label);
  const values: number[][] = corrFields.map((fa) =>
    corrFields.map((fb) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of eligibleHist) {
        const va = r[fa.key];
        const vb = r[fb.key];
        if (typeof va === 'number' && typeof vb === 'number') {
          xs.push(va);
          ys.push(vb);
        }
      }
      return Number(pearsonCorrelation(xs, ys).toFixed(2));
    })
  );

  const attrIdx = corrFields.length - 1;
  const attritionCorrelations = corrFields
    .slice(0, attrIdx)
    .map((f, i) => ({ label: f.label, r: values[i][attrIdx] }))
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  return {
    activeCount: filteredCurrent.length,
    recentExitCount: filteredRecent.length,
    recentExitDetails: filteredRecent,
    eligibleHistoricalCount: eligibleHist.length,
    historicalAttritionCount: histExits,
    historicalAttritionRate: histRate,
    avgSatisfaction: mean(currentSat),
    avgMonthlyOvertime: mean(currentOt),
    avgWorkload: mean(currentWork),
    avgManagerSupport: mean(currentMgr),
    forecast90,
    quarterlyTrends,
    departmentAttrition,
    satisfactionVsAttrition,
    overtimeWorkloadMatrix,
    retentionFactorComparison,
    departmentDistribution,
    correlationMatrix: { labels, values, attritionCorrelations },
  };
}

export function formatCAD(amount: number): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPct(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals)}%`;
}
