export type RecordType = 'Historical' | 'Current' | 'Recent Exit';

export interface EmployeeRecord {
  Employee_ID: string;
  Record_Type: RecordType;
  Snapshot_Date: string; // YYYY-MM-DD
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Hire_Date: string;
  Tenure_Months: number | null;
  Annual_Salary_CAD: number | null;
  Overtime_Hours_Last_30_Days: number | null;
  Workload_Score: number | null;
  Job_Satisfaction_Score: number | null;
  Work_Life_Balance_Score: number | null;
  Manager_Support_Score: number | null;
  Engagement_Score: number | null;
  Performance_Rating: number | null;
  Training_Hours_Last_90_Days: number | null;
  Absence_Days_Last_90_Days: number | null;
  Months_Since_Last_Promotion: number | null;
  Estimated_Replacement_Cost_CAD: number | null;
  Attrition_Within_90_Days: number | null; // 0 | 1 | null
  Exit_Date: string | null;
  Employment_Status: string;
}

export interface DatasetBundle {
  sourceName: string;
  loadedAt: string;
  referenceDate: string; // e.g., '2026-12-01'
  allRecords: EmployeeRecord[];
  historical: EmployeeRecord[];
  current: EmployeeRecord[];
  recentExits: EmployeeRecord[];
  warnings: string[];
  uniqueValues: {
    departments: string[];
    jobRoles: string[];
    workLocations: string[];
    workArrangements: string[];
    shiftPatterns: string[];
    employmentTypes: string[];
    rolesByDepartment: Record<string, string[]>;
  };
}

export interface DashboardFilters {
  department: string;
  jobRole: string;
  workLocation: string;
  shiftPattern: string;
}

export interface ConfusionMatrix {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface ModelMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  brierScore: number;
  decisionThreshold: number;
  trainSize: number;
  testSize: number;
  trainPositiveRate: number;
  testPositiveRate: number;
  trainDateRange: [string, string];
  testDateRange: [string, string];
  confusionMatrix: ConfusionMatrix;
  rocCurve: { fpr: number; tpr: number }[];
}

export interface FeatureWeight {
  featureKey: string;
  label: string;
  category?: string;
  coefficient: number; // log-odds per 1 SD (numerical) or vs reference (categorical)
  absImportance: number;
  direction: 'increases_risk' | 'reduces_risk';
}

export interface HorizonModelResult {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  eligibleCount: number;
  positiveCount: number;
  metrics: ModelMetrics | null;
  featureWeights: FeatureWeight[];
  groupedImportance: {
    variable: string;
    label: string;
    importance: number;
    signedEffect: number;
    direction: 'increases_risk' | 'reduces_risk' | 'mixed';
  }[];
  predictRecord: (record: Partial<EmployeeRecord>) => {
    probability: number;
    ciLow: number;
    ciHigh: number;
    logit: number;
    logitSe: number;
    contributions: { label: string; variable: string; contribution: number }[];
    designVector: number[];
  };
  /** Exact Fisher-information covariance matrix of coefficients for aggregate CI */
  covarianceMatrix: number[][];
}

export interface WorkforceForecast {
  horizonDays: 30 | 60 | 90;
  supported: boolean;
  unsupportedReason?: string;
  expectedDepartures: number;
  departuresCiLow: number;
  departuresCiHigh: number;
  expectedCostCAD: number;
  costCiLow: number;
  costCiHigh: number;
  meanProbability: number;
  departmentBreakdown: {
    department: string;
    headcount: number;
    expectedDepartures: number;
    expectedRate: number;
    expectedCostCAD: number;
  }[];
}

export interface TrainedAttritionSuite {
  referenceDate: string;
  model30: HorizonModelResult;
  model60: HorizonModelResult;
  model90: HorizonModelResult;
  forecast30: WorkforceForecast;
  forecast60: WorkforceForecast;
  forecast90: WorkforceForecast;
  representativeProfile: SimulatorProfile;
  excludedFeatures: string[];
  modelLimitations: string[];
}

export interface WhatIfAdjustments {
  salaryIncreasePct: number; // 0 to 20%
  overtimeReductionHrs: number; // 0 to 20 hrs
  satisfactionBoost: number; // 0 to 2.0 points
  workloadReduction: number; // 0 to 2.0 points
  managerSupportBoost: number; // 0 to 2.0 points
}

export interface SimulatorProfile {
  Department: string;
  Job_Role: string;
  Work_Location: string;
  Work_Arrangement: string;
  Shift_Pattern: string;
  Employment_Type: string;
  Annual_Salary_CAD: number;
  Tenure_Months: number;
  Overtime_Hours_Last_30_Days: number;
  Workload_Score: number;
  Job_Satisfaction_Score: number;
  Work_Life_Balance_Score: number;
  Manager_Support_Score: number;
  Engagement_Score: number;
  Performance_Rating: number;
  Training_Hours_Last_90_Days: number;
  Absence_Days_Last_90_Days: number;
  Months_Since_Last_Promotion: number;
}

export interface IndividualSimulationResult {
  prob30: number | null;
  prob60: number | null;
  prob90: number;
  ci90: [number, number];
  ci60: [number, number] | null;
  ci30: [number, number] | null;
  remainProb90: number;
  monotonicAdjusted: boolean;
  windowProbabilities: {
    days0to30: number;
    days31to60: number;
    days61to90: number;
    remainBeyond90: number;
  } | null;
  mostLikelyExitWindow: string | null;
  outlookTier: 'Low Risk' | 'Moderate Risk' | 'Elevated Risk' | 'High Risk';
  topRiskDrivers: { label: string; variable: string; contribution: number }[];
  topProtectiveDrivers: { label: string; variable: string; contribution: number }[];
  recommendedInterventions: {
    title: string;
    targetFactor: string;
    rationale: string;
  }[];
}
