import { daysBetween, isValidIsoDate } from '../data/csvLoader';
import {
  DatasetBundle,
  EmployeeRecord,
  FeatureWeight,
  HorizonModelResult,
  IndividualSimulationResult,
  ModelMetrics,
  SimulatorProfile,
  TrainedAttritionSuite,
  WhatIfAdjustments,
  WorkforceForecast,
} from '../types/workforce';

export const NUMERIC_FEATURES: {
  key: keyof EmployeeRecord;
  label: string;
}[] = [
  { key: 'Tenure_Months', label: 'Tenure (Months)' },
  { key: 'Annual_Salary_CAD', label: 'Annual Salary (CAD)' },
  { key: 'Overtime_Hours_Last_30_Days', label: 'Monthly Overtime (Hrs)' },
  { key: 'Workload_Score', label: 'Workload Score' },
  { key: 'Job_Satisfaction_Score', label: 'Job Satisfaction' },
  { key: 'Work_Life_Balance_Score', label: 'Work-Life Balance' },
  { key: 'Manager_Support_Score', label: 'Manager Support' },
  { key: 'Engagement_Score', label: 'Engagement Score' },
  { key: 'Performance_Rating', label: 'Performance Rating' },
  { key: 'Training_Hours_Last_90_Days', label: 'Training Hours (90d)' },
  { key: 'Absence_Days_Last_90_Days', label: 'Absence Days (90d)' },
  { key: 'Months_Since_Last_Promotion', label: 'Months Since Promotion' },
];

export const CATEGORICAL_FEATURES: {
  key: keyof EmployeeRecord;
  label: string;
}[] = [
  { key: 'Department', label: 'Department' },
  { key: 'Job_Role', label: 'Job Role' },
  { key: 'Work_Location', label: 'Work Location' },
  { key: 'Work_Arrangement', label: 'Work Arrangement' },
  { key: 'Shift_Pattern', label: 'Shift Pattern' },
  { key: 'Employment_Type', label: 'Employment Type' },
];

export const EXCLUDED_FEATURES = [
  'Employee_ID (Identifier)',
  'Record_Type (Partition Label)',
  'Snapshot_Date & Hire_Date (Temporal / Leakage)',
  'Exit_Date & Employment_Status (Outcome Leakage)',
  'Attrition_Within_90_Days (Target Outcome)',
  'Estimated_Replacement_Cost_CAD (Financial Cost Proxy)',
  'Protected Attributes (Excluded by Governance)',
];

function sigmoid(z: number): number {
  if (z > 35) return 1 - 1e-15;
  if (z < -35) return 1e-15;
  return 1 / (1 + Math.exp(-z));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mode(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) {
    if (!v) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best = '';
  let bestCount = -1;
  for (const [k, c] of counts.entries()) {
    if (c > bestCount) {
      best = k;
      bestCount = c;
    }
  }
  return best;
}

/**
 * Invert a symmetric positive-definite matrix via Gauss-Jordan elimination with partial pivoting.
 */
function invertMatrix(A: number[][]): number[][] {
  const n = A.length;
  const aug: number[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(2 * n).fill(0);
    for (let j = 0; j < n; j++) row[j] = A[i][j];
    row[n + i] = 1;
    return row;
  });

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(aug[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      aug[col][col] += 1e-6;
    } else if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * n; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map((row) => row.slice(n));
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = Math.abs(M[col][col]) < 1e-12 ? 1e-6 : M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
    const diag = Math.abs(M[i][i]) < 1e-12 ? 1e-6 : M[i][i];
    x[i] = sum / diag;
  }
  return x;
}

interface FittedPreprocessor {
  numMedians: Record<string, number>;
  numMeans: Record<string, number>;
  numStds: Record<string, number>;
  catModes: Record<string, string>;
  catEncodedCategories: Record<string, string[]>; // excludes reference category
  featureSpecs: {
    index: number; // 1-based after intercept
    variable: string;
    label: string;
    category?: string;
    isNumeric: boolean;
  }[];
  transform: (record: Partial<EmployeeRecord>) => number[]; // starts with 1 (intercept)
}

/**
 * Fits missing-value imputation, categorical one-hot encoding, and z-score standardization
 * STRICTLY on training records to prevent data leakage.
 */
function fitPreprocessor(trainRecords: EmployeeRecord[]): FittedPreprocessor {
  const numMedians: Record<string, number> = {};
  const numMeans: Record<string, number> = {};
  const numStds: Record<string, number> = {};

  for (const feat of NUMERIC_FEATURES) {
    const vals = trainRecords
      .map((r) => r[feat.key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const med = median(vals);
    numMedians[feat.key] = med;

    const imputed = trainRecords.map((r) => {
      const v = r[feat.key];
      return typeof v === 'number' && Number.isFinite(v) ? v : med;
    });
    const mean = imputed.reduce((s, v) => s + v, 0) / Math.max(1, imputed.length);
    const variance =
      imputed.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, imputed.length);
    const std = Math.sqrt(variance);
    numMeans[feat.key] = mean;
    numStds[feat.key] = std > 1e-8 ? std : 1;
  }

  const catModes: Record<string, string> = {};
  const catEncodedCategories: Record<string, string[]> = {};

  for (const feat of CATEGORICAL_FEATURES) {
    const vals = trainRecords.map((r) => String(r[feat.key] ?? '').trim()).filter(Boolean);
    const m = mode(vals);
    catModes[feat.key] = m;

    const counts = new Map<string, number>();
    for (const r of trainRecords) {
      const v = String(r[feat.key] ?? '').trim() || m;
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const sortedCats = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k]) => k);

    // Drop the most frequent category as reference level; skip single-level columns
    catEncodedCategories[feat.key] = sortedCats.length > 1 ? sortedCats.slice(1) : [];
  }

  const featureSpecs: FittedPreprocessor['featureSpecs'] = [];
  let idx = 1;
  for (const feat of NUMERIC_FEATURES) {
    featureSpecs.push({
      index: idx++,
      variable: feat.key,
      label: feat.label,
      isNumeric: true,
    });
  }
  for (const feat of CATEGORICAL_FEATURES) {
    for (const cat of catEncodedCategories[feat.key]) {
      featureSpecs.push({
        index: idx++,
        variable: feat.key,
        label: `${feat.label}: ${cat}`,
        category: cat,
        isNumeric: false,
      });
    }
  }

  const transform = (record: Partial<EmployeeRecord>): number[] => {
    const vec: number[] = [1]; // intercept
    for (const feat of NUMERIC_FEATURES) {
      const raw = record[feat.key];
      const val =
        typeof raw === 'number' && Number.isFinite(raw) ? raw : numMedians[feat.key];
      vec.push((val - numMeans[feat.key]) / numStds[feat.key]);
    }
    for (const feat of CATEGORICAL_FEATURES) {
      const raw = String(record[feat.key] ?? '').trim() || catModes[feat.key];
      for (const cat of catEncodedCategories[feat.key]) {
        vec.push(raw === cat ? 1 : 0);
      }
    }
    return vec;
  };

  return {
    numMedians,
    numMeans,
    numStds,
    catModes,
    catEncodedCategories,
    featureSpecs,
    transform,
  };
}

/**
 * Fits L2-regularized Logistic Regression via Newton-Raphson (IRLS).
 * Returns parameter vector beta and asymptotic covariance matrix (X^T W X + lambda I)^-1.
 */
function fitLogisticIRLS(
  X: number[][],
  y: number[],
  lambda = 2.0,
  maxIter = 25
): { beta: number[]; covariance: number[][] } {
  const n = X.length;
  const p = X[0].length;
  const beta = new Array<number>(p).fill(0);

  // Initialize intercept with log-odds of base rate
  const posRate = Math.min(0.99, Math.max(0.01, y.reduce((s, v) => s + v, 0) / n));
  beta[0] = Math.log(posRate / (1 - posRate));

  let H: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));

  for (let iter = 0; iter < maxIter; iter++) {
    const grad = new Array<number>(p).fill(0);
    H = Array.from({ length: p }, () => new Array<number>(p).fill(0));

    for (let i = 0; i < n; i++) {
      let eta = 0;
      const xi = X[i];
      for (let j = 0; j < p; j++) eta += xi[j] * beta[j];
      const prob = sigmoid(eta);
      const err = prob - y[i];
      const w = Math.max(1e-6, prob * (1 - prob));

      for (let j = 0; j < p; j++) {
        grad[j] += xi[j] * err;
        const wxi = w * xi[j];
        for (let k = j; k < p; k++) {
          H[j][k] += wxi * xi[k];
        }
      }
    }

    // Symmetrize and apply L2 penalty (not on intercept j=0)
    for (let j = 0; j < p; j++) {
      for (let k = 0; k < j; k++) H[j][k] = H[k][j];
      if (j > 0) {
        grad[j] += lambda * beta[j];
        H[j][j] += lambda;
      } else {
        H[0][0] += 1e-6;
      }
    }

    const step = solveLinearSystem(H, grad);
    let maxStep = 0;
    for (let j = 0; j < p; j++) {
      beta[j] -= step[j];
      maxStep = Math.max(maxStep, Math.abs(step[j]));
    }
    if (maxStep < 1e-6) break;
  }

  // Final Hessian at convergence for exact covariance matrix
  const finalH = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < n; i++) {
    let eta = 0;
    const xi = X[i];
    for (let j = 0; j < p; j++) eta += xi[j] * beta[j];
    const prob = sigmoid(eta);
    const w = Math.max(1e-6, prob * (1 - prob));
    for (let j = 0; j < p; j++) {
      const wxi = w * xi[j];
      for (let k = j; k < p; k++) finalH[j][k] += wxi * xi[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) finalH[j][k] = finalH[k][j];
    finalH[j][j] += j === 0 ? 1e-6 : lambda;
  }

  const covariance = invertMatrix(finalH);
  return { beta, covariance };
}

function computeRocAuc(
  yTrue: number[],
  probs: number[]
): { auc: number; curve: { fpr: number; tpr: number }[] } {
  const pairs = yTrue.map((y, i) => ({ y, p: probs[i] })).sort((a, b) => b.p - a.p);
  const totalPos = yTrue.filter((v) => v === 1).length;
  const totalNeg = yTrue.length - totalPos;
  if (totalPos === 0 || totalNeg === 0) {
    return { auc: 0.5, curve: [{ fpr: 0, tpr: 0 }, { fpr: 1, tpr: 1 }] };
  }

  let tp = 0;
  let fp = 0;
  const curve: { fpr: number; tpr: number }[] = [{ fpr: 0, tpr: 0 }];

  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i].y === 1) tp++;
    else fp++;
    if (i === pairs.length - 1 || pairs[i].p !== pairs[i + 1].p) {
      curve.push({ fpr: fp / totalNeg, tpr: tp / totalPos });
    }
  }

  let auc = 0;
  for (let i = 1; i < curve.length; i++) {
    auc += ((curve[i].fpr - curve[i - 1].fpr) * (curve[i].tpr + curve[i - 1].tpr)) / 2;
  }
  return { auc, curve };
}

function quadForm(v: number[], M: number[][]): number {
  let total = 0;
  const p = v.length;
  for (let i = 0; i < p; i++) {
    if (v[i] === 0) continue;
    let rowSum = 0;
    const Mi = M[i];
    for (let j = 0; j < p; j++) {
      if (v[j] !== 0) rowSum += Mi[j] * v[j];
    }
    total += v[i] * rowSum;
  }
  return Math.max(0, total);
}

function trainHorizonModel(
  historical: EmployeeRecord[],
  referenceDate: string,
  horizonDays: 30 | 60 | 90
): HorizonModelResult {
  const emptyPredict = (): ReturnType<HorizonModelResult['predictRecord']> => ({
    probability: 0,
    ciLow: 0,
    ciHigh: 0,
    logit: 0,
    logitSe: 0,
    contributions: [],
    designVector: [1],
  });

  // Step 1: Follow-up eligibility check relative to reporting reference date
  const eligible = historical.filter(
    (r) =>
      isValidIsoDate(r.Snapshot_Date) &&
      daysBetween(r.Snapshot_Date, referenceDate) >= horizonDays &&
      (r.Attrition_Within_90_Days === 0 || r.Attrition_Within_90_Days === 1)
  );

  if (eligible.length < 30) {
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Insufficient eligible historical records with at least ${horizonDays} days of follow-up (${eligible.length} found).`,
      eligibleCount: eligible.length,
      positiveCount: 0,
      metrics: null,
      featureWeights: [],
      groupedImportance: [],
      predictRecord: emptyPredict,
      covarianceMatrix: [[0]],
    };
  }

  // For 30 and 60 days, verify complete Exit_Date coverage among 90-day resignations
  if (horizonDays < 90) {
    const pos90 = eligible.filter((r) => r.Attrition_Within_90_Days === 1);
    const validExitPos = pos90.filter(
      (r) => r.Exit_Date && isValidIsoDate(r.Exit_Date) && daysBetween(r.Snapshot_Date, r.Exit_Date) >= 0
    );
    if (pos90.length === 0 || validExitPos.length / pos90.length < 0.95) {
      return {
        horizonDays,
        supported: false,
        unsupportedReason: `Exit dates are incomplete for historical resignations, so ${horizonDays}-day follow-up labels cannot be verified.`,
        eligibleCount: eligible.length,
        positiveCount: 0,
        metrics: null,
        featureWeights: [],
        groupedImportance: [],
        predictRecord: emptyPredict,
        covarianceMatrix: [[0]],
      };
    }
  }

  // Chronological sort (ascending Snapshot_Date, tie-break by Employee_ID)
  const sorted = [...eligible].sort(
    (a, b) =>
      a.Snapshot_Date.localeCompare(b.Snapshot_Date) ||
      a.Employee_ID.localeCompare(b.Employee_ID)
  );

  const labelFor = (r: EmployeeRecord): number => {
    if (r.Attrition_Within_90_Days !== 1) return 0;
    if (horizonDays === 90) return 1;
    if (!r.Exit_Date) return 0;
    const d = daysBetween(r.Snapshot_Date, r.Exit_Date);
    return d >= 0 && d <= horizonDays ? 1 : 0;
  };

  const labels = sorted.map(labelFor);
  const totalPos = labels.reduce((s, v) => s + v, 0);

  // Strict chronological 80/20 train/test split
  const splitIdx = Math.floor(sorted.length * 0.8);
  const trainRecs = sorted.slice(0, splitIdx);
  const testRecs = sorted.slice(splitIdx);
  const yTrain = labels.slice(0, splitIdx);
  const yTest = labels.slice(splitIdx);

  const trainPos = yTrain.reduce((s, v) => s + v, 0);
  const testPos = yTest.reduce((s, v) => s + v, 0);

  if (trainPos < 5 || testPos < 2 || trainPos === yTrain.length || testPos === yTest.length) {
    return {
      horizonDays,
      supported: false,
      unsupportedReason: `Too few ${horizonDays}-day resignation events in chronological train/test splits (train: ${trainPos}, test: ${testPos}) to support reliable modeling.`,
      eligibleCount: eligible.length,
      positiveCount: totalPos,
      metrics: null,
      featureWeights: [],
      groupedImportance: [],
      predictRecord: emptyPredict,
      covarianceMatrix: [[0]],
    };
  }

  // Fit preprocessing STRICTLY on trainRecs
  const prep = fitPreprocessor(trainRecs);
  const XTrain = trainRecs.map((r) => prep.transform(r));
  const XTest = testRecs.map((r) => prep.transform(r));

  // Regularization scaled mildly for class imbalance stability
  const lambda = horizonDays === 30 ? 4.0 : horizonDays === 60 ? 3.0 : 2.5;
  const { beta, covariance } = fitLogisticIRLS(XTrain, yTrain, lambda);

  // Evaluate on chronological holdout test set
  const testProbs = XTest.map((x) => {
    let eta = 0;
    for (let j = 0; j < x.length; j++) eta += x[j] * beta[j];
    return sigmoid(eta);
  });

  // Select classification threshold strictly on training split (never peeking at test data).
  // For 90-day horizon (~30% base rate), standard 0.50 is well-behaved; for rarer 30/60-day
  // horizons, select the training-set threshold maximizing F1 within [0.10, 0.50].
  const trainProbs = XTrain.map((x) => {
    let eta = 0;
    for (let j = 0; j < x.length; j++) eta += x[j] * beta[j];
    return sigmoid(eta);
  });
  let threshold = 0.5;
  if (horizonDays < 90) {
    let bestF1 = -1;
    for (let t = 0.1; t <= 0.501; t += 0.02) {
      let trTp = 0,
        trFp = 0,
        trFn = 0;
      for (let i = 0; i < yTrain.length; i++) {
        const pr = trainProbs[i] >= t ? 1 : 0;
        if (pr === 1 && yTrain[i] === 1) trTp++;
        else if (pr === 1 && yTrain[i] === 0) trFp++;
        else if (pr === 0 && yTrain[i] === 1) trFn++;
      }
      const trPrec = trTp + trFp > 0 ? trTp / (trTp + trFp) : 0;
      const trRec = trTp + trFn > 0 ? trTp / (trTp + trFn) : 0;
      const trF1 = trPrec + trRec > 0 ? (2 * trPrec * trRec) / (trPrec + trRec) : 0;
      if (trF1 > bestF1) {
        bestF1 = trF1;
        threshold = Number(t.toFixed(2));
      }
    }
  }

  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  let brierSum = 0;
  for (let i = 0; i < yTest.length; i++) {
    const pred = testProbs[i] >= threshold ? 1 : 0;
    const actual = yTest[i];
    brierSum += (testProbs[i] - actual) ** 2;
    if (pred === 1 && actual === 1) tp++;
    else if (pred === 1 && actual === 0) fp++;
    else if (pred === 0 && actual === 0) tn++;
    else fn++;
  }

  const accuracy = (tp + tn) / Math.max(1, yTest.length);
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const { auc, curve } = computeRocAuc(yTest, testProbs);

  const metrics: ModelMetrics = {
    accuracy,
    precision,
    recall,
    f1,
    rocAuc: auc,
    brierScore: brierSum / Math.max(1, yTest.length),
    decisionThreshold: threshold,
    trainSize: trainRecs.length,
    testSize: testRecs.length,
    trainPositiveRate: trainPos / trainRecs.length,
    testPositiveRate: testPos / testRecs.length,
    trainDateRange: [trainRecs[0].Snapshot_Date, trainRecs[trainRecs.length - 1].Snapshot_Date],
    testDateRange: [testRecs[0].Snapshot_Date, testRecs[testRecs.length - 1].Snapshot_Date],
    confusionMatrix: { tp, fp, tn, fn },
    rocCurve: curve,
  };

  // Feature weights
  const featureWeights: FeatureWeight[] = prep.featureSpecs
    .map((spec) => {
      const coef = beta[spec.index];
      return {
        featureKey: spec.variable,
        label: spec.label,
        category: spec.category,
        coefficient: coef,
        absImportance: Math.abs(coef),
        direction: (coef >= 0 ? 'increases_risk' : 'reduces_risk') as
          | 'increases_risk'
          | 'reduces_risk',
      };
    })
    .sort((a, b) => b.absImportance - a.absImportance);

  // Group importance by variable (sum of abs coef for numeric, max abs coef across levels for categorical)
  const varLabelMap = new Map<string, string>();
  NUMERIC_FEATURES.forEach((f) => varLabelMap.set(f.key, f.label));
  CATEGORICAL_FEATURES.forEach((f) => varLabelMap.set(f.key, f.label));

  const groupMap = new Map<
    string,
    { maxAbs: number; signed: number; isNumeric: boolean }
  >();
  for (const spec of prep.featureSpecs) {
    const coef = beta[spec.index];
    const existing = groupMap.get(spec.variable);
    if (!existing || Math.abs(coef) > existing.maxAbs) {
      groupMap.set(spec.variable, {
        maxAbs: Math.abs(coef),
        signed: coef,
        isNumeric: spec.isNumeric,
      });
    }
  }

  const groupedImportance = Array.from(groupMap.entries())
    .map(([variable, info]) => ({
      variable,
      label: varLabelMap.get(variable) ?? variable,
      importance: info.maxAbs,
      signedEffect: info.signed,
      direction: (!info.isNumeric
        ? 'mixed'
        : info.signed >= 0
          ? 'increases_risk'
          : 'reduces_risk') as 'increases_risk' | 'reduces_risk' | 'mixed',
    }))
    .sort((a, b) => b.importance - a.importance);

  // Predict single record function
  const predictRecord = (record: Partial<EmployeeRecord>) => {
    const x = prep.transform(record);
    let logit = 0;
    for (let j = 0; j < x.length; j++) logit += x[j] * beta[j];
    const probability = sigmoid(logit);
    const logitVar = quadForm(x, covariance);
    const logitSe = Math.sqrt(logitVar);
    const ciLow = sigmoid(logit - 1.96 * logitSe);
    const ciHigh = sigmoid(logit + 1.96 * logitSe);

    // Aggregate log-odds contributions by business variable
    const contribMap = new Map<string, { label: string; variable: string; contribution: number }>();
    for (const spec of prep.featureSpecs) {
      const c = x[spec.index] * beta[spec.index];
      const existing = contribMap.get(spec.variable);
      if (existing) {
        existing.contribution += c;
      } else {
        contribMap.set(spec.variable, {
          variable: spec.variable,
          label: varLabelMap.get(spec.variable) ?? spec.label,
          contribution: c,
        });
      }
    }

    const contributions = Array.from(contribMap.values()).sort(
      (a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)
    );

    return {
      probability,
      ciLow,
      ciHigh,
      logit,
      logitSe,
      contributions,
      designVector: x,
    };
  };

  return {
    horizonDays,
    supported: true,
    eligibleCount: eligible.length,
    positiveCount: totalPos,
    metrics,
    featureWeights,
    groupedImportance,
    predictRecord,
    covarianceMatrix: covariance,
  };
}

/**
 * Aggregates predicted probabilities across current workforce records to compute expected departures,
 * financial replacement exposure in CAD, departmental breakdown, and 95% uncertainty intervals
 * combining Bernoulli process variance + model parameter covariance.
 */
export function computeWorkforceForecast(
  model: HorizonModelResult,
  records: EmployeeRecord[],
  costScaleFactor = 1
): WorkforceForecast {
  if (!model.supported || records.length === 0) {
    return {
      horizonDays: model.horizonDays,
      supported: model.supported,
      unsupportedReason: model.unsupportedReason,
      expectedDepartures: 0,
      departuresCiLow: 0,
      departuresCiHigh: 0,
      expectedCostCAD: 0,
      costCiLow: 0,
      costCiHigh: 0,
      meanProbability: 0,
      departmentBreakdown: [],
    };
  }

  const pDim = model.covarianceMatrix.length;
  const gDep = new Array<number>(pDim).fill(0);
  const gCost = new Array<number>(pDim).fill(0);

  let expDep = 0;
  let bernDepVar = 0;
  let expCost = 0;
  let bernCostVar = 0;

  const deptAgg = new Map<
    string,
    { headcount: number; expDep: number; expCost: number }
  >();

  for (const r of records) {
    const pred = model.predictRecord(r);
    const p = pred.probability;
    const baseCost =
      r.Estimated_Replacement_Cost_CAD ??
      (r.Annual_Salary_CAD ? r.Annual_Salary_CAD * 0.45 : 50000);
    const cost = baseCost * costScaleFactor;

    expDep += p;
    const w = p * (1 - p);
    bernDepVar += w;
    expCost += p * cost;
    bernCostVar += w * cost * cost;

    for (let j = 0; j < pDim; j++) {
      gDep[j] += w * pred.designVector[j];
      gCost[j] += w * cost * pred.designVector[j];
    }

    const d = deptAgg.get(r.Department) ?? { headcount: 0, expDep: 0, expCost: 0 };
    d.headcount += 1;
    d.expDep += p;
    d.expCost += p * cost;
    deptAgg.set(r.Department, d);
  }

  const paramDepVar = quadForm(gDep, model.covarianceMatrix);
  const paramCostVar = quadForm(gCost, model.covarianceMatrix);

  const totalDepSe = Math.sqrt(bernDepVar + paramDepVar);
  const totalCostSe = Math.sqrt(bernCostVar + paramCostVar);

  const departmentBreakdown = Array.from(deptAgg.entries())
    .map(([department, v]) => ({
      department,
      headcount: v.headcount,
      expectedDepartures: v.expDep,
      expectedRate: v.headcount > 0 ? v.expDep / v.headcount : 0,
      expectedCostCAD: v.expCost,
    }))
    .sort((a, b) => b.expectedDepartures - a.expectedDepartures);

  return {
    horizonDays: model.horizonDays,
    supported: true,
    expectedDepartures: expDep,
    departuresCiLow: Math.max(0, expDep - 1.96 * totalDepSe),
    departuresCiHigh: Math.min(records.length, expDep + 1.96 * totalDepSe),
    expectedCostCAD: expCost,
    costCiLow: Math.max(0, expCost - 1.96 * totalCostSe),
    costCiHigh: expCost + 1.96 * totalCostSe,
    meanProbability: expDep / records.length,
    departmentBreakdown,
  };
}

export function buildRepresentativeProfile(current: EmployeeRecord[]): SimulatorProfile {
  const numMed = (key: keyof EmployeeRecord, fallback: number) => {
    const vals = current
      .map((r) => r[key])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return vals.length > 0 ? Math.round(median(vals)) : fallback;
  };
  const catMode = (key: keyof EmployeeRecord, fallback: string) =>
    mode(current.map((r) => String(r[key] ?? ''))) || fallback;

  const dept = catMode('Department', 'Maintenance');
  const deptRoles = current.filter((r) => r.Department === dept).map((r) => r.Job_Role);
  const role = mode(deptRoles) || catMode('Job_Role', 'Reliability Engineer');

  return {
    Department: dept,
    Job_Role: role,
    Work_Location: catMode('Work_Location', 'Calgary'),
    Work_Arrangement: catMode('Work_Arrangement', 'Office'),
    Shift_Pattern: catMode('Shift_Pattern', 'Day'),
    Employment_Type: catMode('Employment_Type', 'Permanent'),
    Annual_Salary_CAD: numMed('Annual_Salary_CAD', 118000),
    Tenure_Months: numMed('Tenure_Months', 84),
    Overtime_Hours_Last_30_Days: numMed('Overtime_Hours_Last_30_Days', 16),
    Workload_Score: numMed('Workload_Score', 3),
    Job_Satisfaction_Score: numMed('Job_Satisfaction_Score', 3),
    Work_Life_Balance_Score: numMed('Work_Life_Balance_Score', 3),
    Manager_Support_Score: numMed('Manager_Support_Score', 3),
    Engagement_Score: numMed('Engagement_Score', 68),
    Performance_Rating: numMed('Performance_Rating', 3),
    Training_Hours_Last_90_Days: numMed('Training_Hours_Last_90_Days', 30),
    Absence_Days_Last_90_Days: numMed('Absence_Days_Last_90_Days', 2),
    Months_Since_Last_Promotion: numMed('Months_Since_Last_Promotion', 28),
  };
}

export function trainAttritionSuite(bundle: DatasetBundle): TrainedAttritionSuite {
  const model30 = trainHorizonModel(bundle.historical, bundle.referenceDate, 30);
  const model60 = trainHorizonModel(bundle.historical, bundle.referenceDate, 60);
  const model90 = trainHorizonModel(bundle.historical, bundle.referenceDate, 90);

  const forecast30 = computeWorkforceForecast(model30, bundle.current);
  const forecast60 = computeWorkforceForecast(model60, bundle.current);
  const forecast90 = computeWorkforceForecast(model90, bundle.current);

  const representativeProfile = buildRepresentativeProfile(bundle.current);

  const modelLimitations = [
    'Trained on synthetic demonstration data (600 historical observations); relationships reflect statistical association rather than verified causal impact.',
    'What-if scenarios assume feature changes translate directly through historical log-odds without unmeasured organizational confounders.',
    'Chronological train/test validation accounts for time drift, but sudden macroeconomic or oil-and-gas commodity shocks are outside the feature space.',
    'Individual predictions are restricted to hypothetical employee profiles for supportive workforce planning—not employee ranking or adverse HR actions.',
  ];

  return {
    referenceDate: bundle.referenceDate,
    model30,
    model60,
    model90,
    forecast30,
    forecast60,
    forecast90,
    representativeProfile,
    excludedFeatures: EXCLUDED_FEATURES,
    modelLimitations,
  };
}

export function applyWhatIfToWorkforce(
  current: EmployeeRecord[],
  adj: WhatIfAdjustments
): EmployeeRecord[] {
  const salaryMult = 1 + adj.salaryIncreasePct / 100;
  return current.map((r) => ({
    ...r,
    Annual_Salary_CAD:
      r.Annual_Salary_CAD !== null ? Math.round(r.Annual_Salary_CAD * salaryMult) : null,
    Overtime_Hours_Last_30_Days:
      r.Overtime_Hours_Last_30_Days !== null
        ? Math.max(0, r.Overtime_Hours_Last_30_Days - adj.overtimeReductionHrs)
        : null,
    Job_Satisfaction_Score:
      r.Job_Satisfaction_Score !== null
        ? Math.min(5, Math.max(1, r.Job_Satisfaction_Score + adj.satisfactionBoost))
        : null,
    Workload_Score:
      r.Workload_Score !== null
        ? Math.min(5, Math.max(1, r.Workload_Score - adj.workloadReduction))
        : null,
    Manager_Support_Score:
      r.Manager_Support_Score !== null
        ? Math.min(5, Math.max(1, r.Manager_Support_Score + adj.managerSupportBoost))
        : null,
  }));
}

/**
 * Pool Adjacent Violators (isotonic regression) on [p30, p60, p90]
 * to enforce monotonic cumulative probabilities p30 <= p60 <= p90.
 */
function enforceMonotonicCumulative(vals: [number, number, number]): {
  adjusted: [number, number, number];
  wasAdjusted: boolean;
} {
  let [a, b, c] = vals;
  let wasAdjusted = false;
  if (a > b) {
    const avg = (a + b) / 2;
    a = avg;
    b = avg;
    wasAdjusted = true;
  }
  if (b > c) {
    const avg = (b + c) / 2;
    b = avg;
    c = avg;
    wasAdjusted = true;
    if (a > b) {
      const avgAll = (vals[0] + vals[1] + vals[2]) / 3;
      a = avgAll;
      b = avgAll;
      c = avgAll;
    }
  }
  return {
    adjusted: [
      Math.max(0, Math.min(1, a)),
      Math.max(0, Math.min(1, b)),
      Math.max(0, Math.min(1, c)),
    ],
    wasAdjusted,
  };
}

export function simulateIndividualProfile(
  suite: TrainedAttritionSuite,
  profile: SimulatorProfile
): IndividualSimulationResult {
  const pred90 = suite.model90.predictRecord(profile);
  const pred60 = suite.model60.supported ? suite.model60.predictRecord(profile) : null;
  const pred30 = suite.model30.supported ? suite.model30.predictRecord(profile) : null;

  let prob30 = pred30 ? pred30.probability : null;
  let prob60 = pred60 ? pred60.probability : null;
  let prob90 = pred90.probability;
  let monotonicAdjusted = false;

  if (prob30 !== null && prob60 !== null) {
    const mono = enforceMonotonicCumulative([prob30, prob60, prob90]);
    [prob30, prob60, prob90] = mono.adjusted;
    monotonicAdjusted = mono.wasAdjusted;
  }

  let windowProbabilities: IndividualSimulationResult['windowProbabilities'] = null;
  let mostLikelyExitWindow: string | null = null;

  if (prob30 !== null && prob60 !== null) {
    const w0to30 = Math.max(0, prob30);
    const w31to60 = Math.max(0, prob60 - prob30);
    const w61to90 = Math.max(0, prob90 - prob60);
    const remainBeyond90 = Math.max(0, 1 - prob90);

    windowProbabilities = {
      days0to30: w0to30,
      days31to60: w31to60,
      days61to90: w61to90,
      remainBeyond90,
    };

    const windows = [
      { label: '0–30 days', val: w0to30 },
      { label: '31–60 days', val: w31to60 },
      { label: '61–90 days', val: w61to90 },
    ].sort((a, b) => b.val - a.val);

    if (prob90 >= 0.15 && windows[0].val > 0.02) {
      mostLikelyExitWindow = windows[0].label;
    } else {
      mostLikelyExitWindow = 'Low 90-day exit signal (likely to remain > 90 days)';
    }
  }

  const outlookTier: IndividualSimulationResult['outlookTier'] =
    prob90 < 0.2
      ? 'Low Risk'
      : prob90 < 0.4
        ? 'Moderate Risk'
        : prob90 < 0.65
          ? 'Elevated Risk'
          : 'High Risk';

  const topRiskDrivers = pred90.contributions
    .filter((c) => c.contribution > 0.05)
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 5);

  const topProtectiveDrivers = pred90.contributions
    .filter((c) => c.contribution < -0.05)
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 4);

  const recommendedInterventions: IndividualSimulationResult['recommendedInterventions'] = [];

  if (profile.Overtime_Hours_Last_30_Days >= 18) {
    recommendedInterventions.push({
      title: 'Rebalance Shift & Overtime Load',
      targetFactor: `Monthly Overtime (${profile.Overtime_Hours_Last_30_Days} hrs)`,
      rationale:
        'Sustained overtime above 18 hrs/month is strongly associated with elevated 90-day attrition; consider cross-training backup coverage or rotational relief.',
    });
  }
  if (profile.Job_Satisfaction_Score <= 2.5) {
    recommendedInterventions.push({
      title: 'Structured Stay Interview & Role Alignment',
      targetFactor: `Job Satisfaction (${profile.Job_Satisfaction_Score}/5)`,
      rationale:
        'Low satisfaction is among the largest statistical risk factors; conduct a supportive career check-in to address daily friction and growth expectations.',
    });
  }
  if (profile.Workload_Score >= 4) {
    recommendedInterventions.push({
      title: 'Workload Reprioritization & Resource Support',
      targetFactor: `Workload Score (${profile.Workload_Score}/5)`,
      rationale:
        'High perceived workload compounds fatigue; audit recurring tasks, delegate non-critical deliverables, and review crew staffing ratios.',
    });
  }
  if (profile.Manager_Support_Score <= 2.5) {
    recommendedInterventions.push({
      title: 'Leadership Coaching & Bi-Weekly 1:1 Check-Ins',
      targetFactor: `Manager Support (${profile.Manager_Support_Score}/5)`,
      rationale:
        'Strengthening visible supervisor advocacy and feedback frequency correlates with stronger retention across both Calgary office and Alberta field teams.',
    });
  }
  if (profile.Work_Life_Balance_Score <= 2.5) {
    recommendedInterventions.push({
      title: 'Schedule Flexibility & Fatigue Recovery',
      targetFactor: `Work-Life Balance (${profile.Work_Life_Balance_Score}/5)`,
      rationale:
        'Explore predictable roster transitions, compressed office weeks, or additional recovery days following peak field turnarounds.',
    });
  }
  if (profile.Months_Since_Last_Promotion >= 42) {
    recommendedInterventions.push({
      title: 'Career Progression & Skills Pathway Review',
      targetFactor: `Months Since Promotion (${profile.Months_Since_Last_Promotion} mos)`,
      rationale:
        'Extended time without role progression can dampen engagement; outline transparent technical or leadership advancement milestones.',
    });
  }
  if (recommendedInterventions.length === 0) {
    recommendedInterventions.push({
      title: 'Maintain Supportive Retention Cadence',
      targetFactor: 'Overall Profile Stability',
      rationale:
        'Current working conditions show favorable retention indicators; continue regular recognition, training investment, and workload monitoring.',
    });
  }

  return {
    prob30,
    prob60,
    prob90,
    ci90: [pred90.ciLow, pred90.ciHigh],
    ci60: pred60 ? [pred60.ciLow, pred60.ciHigh] : null,
    ci30: pred30 ? [pred30.ciLow, pred30.ciHigh] : null,
    remainProb90: Math.max(0, 1 - prob90),
    monotonicAdjusted,
    windowProbabilities,
    mostLikelyExitWindow,
    outlookTier,
    topRiskDrivers,
    topProtectiveDrivers,
    recommendedInterventions: recommendedInterventions.slice(0, 4),
  };
}

/**
 * Generates the real 3D model-inferred probability surface over Overtime (X) x Job Satisfaction (Y).
 */
export function computeProbabilitySurface(
  model90: HorizonModelResult,
  baseProfile: SimulatorProfile
): {
  overtimeAxis: number[];
  satisfactionAxis: number[];
  zProbabilities: number[][]; // rows = satisfactionAxis (Y), cols = overtimeAxis (X) in %
} {
  const overtimeAxis: number[] = [];
  for (let ot = 0; ot <= 30; ot += 2) overtimeAxis.push(ot); // 16 steps

  const satisfactionAxis: number[] = [];
  for (let sat = 1; sat <= 5.001; sat += 0.25) {
    satisfactionAxis.push(Number(sat.toFixed(2))); // 17 steps
  }

  const zProbabilities: number[][] = satisfactionAxis.map((sat) =>
    overtimeAxis.map((ot) => {
      const pred = model90.predictRecord({
        ...baseProfile,
        Overtime_Hours_Last_30_Days: ot,
        Job_Satisfaction_Score: sat,
      });
      return Number((pred.probability * 100).toFixed(2));
    })
  );

  return { overtimeAxis, satisfactionAxis, zProbabilities };
}
