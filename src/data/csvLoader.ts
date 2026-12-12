import Papa from 'papaparse';
import { DatasetBundle, EmployeeRecord, RecordType } from '../types/workforce';

export const DEFAULT_CSV_PATH =
  '/assets/aistudio/Forge_Oil_and_Gas_Employee_Attrition_c10d79eb.csv';
export const DEFAULT_REFERENCE_DATE = '2026-12-01';

const REQUIRED_COLUMNS = [
  'Employee_ID',
  'Record_Type',
  'Snapshot_Date',
  'Department',
  'Job_Role',
  'Work_Location',
  'Shift_Pattern',
  'Annual_Salary_CAD',
  'Overtime_Hours_Last_30_Days',
  'Workload_Score',
  'Job_Satisfaction_Score',
  'Work_Life_Balance_Score',
  'Manager_Support_Score',
  'Engagement_Score',
  'Estimated_Replacement_Cost_CAD',
  'Attrition_Within_90_Days',
];

const MAX_CSV_BYTES = 10 * 1024 * 1024; // 10 MB safety limit

function toNum(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s === '' || s.toLowerCase() === 'na' || s.toLowerCase() === 'null') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function toStr(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val).trim();
}

function normalizeRecordType(raw: string): RecordType | null {
  const lower = raw.trim().toLowerCase();
  if (lower === 'historical') return 'Historical';
  if (lower === 'current') return 'Current';
  if (lower === 'recent exit' || lower === 'recent_exit') return 'Recent Exit';
  return null;
}

export function isValidIsoDate(d: string | null): boolean {
  if (!d) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const dt = new Date(d + 'T00:00:00Z');
  return !Number.isNaN(dt.getTime());
}

export function daysBetween(startIso: string, endIso: string): number {
  const a = new Date(startIso + 'T00:00:00Z').getTime();
  const b = new Date(endIso + 'T00:00:00Z').getTime();
  return Math.round((b - a) / 86_400_000);
}

export function parseWorkforceCsv(
  csvText: string,
  sourceName: string
): { bundle?: DatasetBundle; error?: string } {
  if (!csvText || !csvText.trim()) {
    return { error: 'The uploaded CSV file is empty.' };
  }

  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    return { error: `CSV parsing failed: ${parsed.errors[0].message}` };
  }

  const headers = parsed.meta.fields ?? [];
  const missingCols = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missingCols.length > 0) {
    return {
      error: `Missing required columns: ${missingCols.join(', ')}. Please upload a valid Forge Oil & Gas attrition dataset.`,
    };
  }

  const warnings: string[] = [];
  const allRecords: EmployeeRecord[] = [];
  let skippedInvalidType = 0;

  for (const row of parsed.data) {
    const recType = normalizeRecordType(toStr(row.Record_Type));
    if (!recType) {
      skippedInvalidType++;
      continue;
    }

    const salary = toNum(row.Annual_Salary_CAD);
    const replCost = toNum(row.Estimated_Replacement_Cost_CAD);
    const attrRaw = toNum(row.Attrition_Within_90_Days);
    const attrVal = attrRaw === 0 || attrRaw === 1 ? attrRaw : null;

    const exitDateRaw = toStr(row.Exit_Date);
    const exitDate = exitDateRaw && isValidIsoDate(exitDateRaw) ? exitDateRaw : null;

    allRecords.push({
      Employee_ID: toStr(row.Employee_ID, `ROW-${allRecords.length + 1}`),
      Record_Type: recType,
      Snapshot_Date: toStr(row.Snapshot_Date),
      Department: toStr(row.Department, 'Unassigned'),
      Job_Role: toStr(row.Job_Role, 'Unassigned'),
      Work_Location: toStr(row.Work_Location, 'Calgary'),
      Work_Arrangement: toStr(row.Work_Arrangement, 'Office'),
      Shift_Pattern: toStr(row.Shift_Pattern, 'Day'),
      Employment_Type: toStr(row.Employment_Type, 'Permanent'),
      Hire_Date: toStr(row.Hire_Date),
      Tenure_Months: toNum(row.Tenure_Months),
      Annual_Salary_CAD: salary,
      Overtime_Hours_Last_30_Days: toNum(row.Overtime_Hours_Last_30_Days),
      Workload_Score: toNum(row.Workload_Score),
      Job_Satisfaction_Score: toNum(row.Job_Satisfaction_Score),
      Work_Life_Balance_Score: toNum(row.Work_Life_Balance_Score),
      Manager_Support_Score: toNum(row.Manager_Support_Score),
      Engagement_Score: toNum(row.Engagement_Score),
      Performance_Rating: toNum(row.Performance_Rating),
      Training_Hours_Last_90_Days: toNum(row.Training_Hours_Last_90_Days),
      Absence_Days_Last_90_Days: toNum(row.Absence_Days_Last_90_Days),
      Months_Since_Last_Promotion: toNum(row.Months_Since_Last_Promotion),
      Estimated_Replacement_Cost_CAD:
        replCost !== null ? replCost : salary !== null ? Math.round(salary * 0.45) : null,
      Attrition_Within_90_Days: attrVal,
      Exit_Date: exitDate,
      Employment_Status: toStr(row.Employment_Status),
    });
  }

  if (skippedInvalidType > 0) {
    warnings.push(
      `Skipped ${skippedInvalidType} row(s) with unrecognized Record_Type (expected Historical, Current, or Recent Exit).`
    );
  }

  const historical = allRecords.filter((r) => r.Record_Type === 'Historical');
  const current = allRecords.filter((r) => r.Record_Type === 'Current');
  const recentExits = allRecords.filter((r) => r.Record_Type === 'Recent Exit');

  if (historical.length < 20) {
    return {
      error: `At least 20 Historical records are required to train predictive models (found ${historical.length}).`,
    };
  }
  if (current.length === 0) {
    return {
      error: 'No Current employee records were found in this CSV.',
    };
  }

  // Determine reporting reference date from Current snapshot dates (fallback to 2026-12-01)
  const validCurrentDates = current
    .map((r) => r.Snapshot_Date)
    .filter((d) => isValidIsoDate(d))
    .sort();
  const referenceDate =
    validCurrentDates.length > 0
      ? validCurrentDates[validCurrentDates.length - 1]
      : DEFAULT_REFERENCE_DATE;

  const uniqueSorted = (vals: string[]) =>
    Array.from(new Set(vals.filter(Boolean))).sort((a, b) => a.localeCompare(b));

  const rolesByDepartment: Record<string, string[]> = {};
  for (const r of allRecords) {
    if (!rolesByDepartment[r.Department]) rolesByDepartment[r.Department] = [];
    if (!rolesByDepartment[r.Department].includes(r.Job_Role)) {
      rolesByDepartment[r.Department].push(r.Job_Role);
    }
  }
  for (const dept of Object.keys(rolesByDepartment)) {
    rolesByDepartment[dept].sort((a, b) => a.localeCompare(b));
  }

  return {
    bundle: {
      sourceName,
      loadedAt: new Date().toISOString(),
      referenceDate,
      allRecords,
      historical,
      current,
      recentExits,
      warnings,
      uniqueValues: {
        departments: uniqueSorted(allRecords.map((r) => r.Department)),
        jobRoles: uniqueSorted(allRecords.map((r) => r.Job_Role)),
        workLocations: uniqueSorted(allRecords.map((r) => r.Work_Location)),
        workArrangements: uniqueSorted(allRecords.map((r) => r.Work_Arrangement)),
        shiftPatterns: uniqueSorted(allRecords.map((r) => r.Shift_Pattern)),
        employmentTypes: uniqueSorted(allRecords.map((r) => r.Employment_Type)),
        rolesByDepartment,
      },
    },
  };
}

export async function loadDefaultDataset(): Promise<{
  bundle?: DatasetBundle;
  error?: string;
}> {
  try {
    const res = await fetch(DEFAULT_CSV_PATH, { cache: 'no-store' });
    if (!res.ok) {
      return { error: `Failed to fetch dataset (${res.status} ${res.statusText}).` };
    }
    const text = await res.text();
    return parseWorkforceCsv(text, 'Forge_Oil_and_Gas_Employee_Attrition.csv');
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? `Could not load default dataset: ${err.message}`
          : 'Could not load default dataset.',
    };
  }
}

export async function parseUploadedCsvFile(
  file: File
): Promise<{ bundle?: DatasetBundle; error?: string }> {
  if (!file.name.toLowerCase().endsWith('.csv')) {
    return { error: 'Please select a valid .csv file.' };
  }
  if (file.size > MAX_CSV_BYTES) {
    return { error: 'CSV file exceeds the 10 MB maximum size limit.' };
  }
  try {
    const text = await file.text();
    return parseWorkforceCsv(text, file.name);
  } catch (err) {
    return {
      error: err instanceof Error ? `Failed to read CSV file: ${err.message}` : 'Failed to read CSV file.',
    };
  }
}
