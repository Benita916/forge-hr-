import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { simulateIndividualProfile } from '../ml/attritionModel';
import {
  DatasetBundle,
  IndividualSimulationResult,
  SimulatorProfile,
  TrainedAttritionSuite,
} from '../types/workforce';
import { formatCAD, formatPct } from '../utils/analytics';

interface SimulatorAiExplanation {
  plainLanguageSummary: string;
  keyDriversExplanation: string;
  supportiveActions: string[];
  governanceReminder: string;
}

interface AttritionSimulatorProps {
  bundle: DatasetBundle;
  suite: TrainedAttritionSuite;
  isDark: boolean;
}

interface SamplePreset {
  id: string;
  label: string;
  subtitle: string;
  profile: SimulatorProfile;
}

function buildSamplePresets(bundle: DatasetBundle): SamplePreset[] {
  const hasDept = (d: string) => bundle.uniqueValues.departments.includes(d);
  const firstDept = bundle.uniqueValues.departments[0] ?? 'Engineering';
  const roleFor = (d: string, preferred: string) => {
    const roles = bundle.uniqueValues.rolesByDepartment[d] ?? bundle.uniqueValues.jobRoles;
    return roles.includes(preferred) ? preferred : roles[0] ?? preferred;
  };
  const loc = (preferred: string) =>
    bundle.uniqueValues.workLocations.includes(preferred)
      ? preferred
      : bundle.uniqueValues.workLocations[0] ?? 'Calgary';

  const d1 = hasDept('Drilling') ? 'Drilling' : firstDept;
  const d2 = hasDept('Corporate IT') ? 'Corporate IT' : firstDept;
  const d3 = hasDept('Production') ? 'Production' : firstDept;

  return [
    {
      id: 'high-strain-field',
      label: 'Profile A · High-Strain Field Role',
      subtitle: 'High overtime, heavy workload, low satisfaction',
      profile: {
        Department: d1,
        Job_Role: roleFor(d1, 'Drilling Engineer'),
        Work_Location: loc('Fort McMurray'),
        Work_Arrangement: 'Field',
        Shift_Pattern: 'Rotational',
        Employment_Type: 'Permanent',
        Annual_Salary_CAD: 124000,
        Tenure_Months: 44,
        Overtime_Hours_Last_30_Days: 28,
        Workload_Score: 5,
        Job_Satisfaction_Score: 1,
        Work_Life_Balance_Score: 1,
        Manager_Support_Score: 2,
        Engagement_Score: 38,
        Performance_Rating: 4,
        Training_Hours_Last_90_Days: 10,
        Absence_Days_Last_90_Days: 4,
        Months_Since_Last_Promotion: 40,
      },
    },
    {
      id: 'moderate-office',
      label: 'Profile B · Calgary Office Mid-Tenure',
      subtitle: 'Moderate overtime, promotion gap, neutral satisfaction',
      profile: {
        Department: d2,
        Job_Role: roleFor(d2, 'IT Analyst'),
        Work_Location: loc('Calgary'),
        Work_Arrangement: 'Office',
        Shift_Pattern: 'Day',
        Employment_Type: 'Permanent',
        Annual_Salary_CAD: 104000,
        Tenure_Months: 78,
        Overtime_Hours_Last_30_Days: 18,
        Workload_Score: 3,
        Job_Satisfaction_Score: 3,
        Work_Life_Balance_Score: 3,
        Manager_Support_Score: 3,
        Engagement_Score: 66,
        Performance_Rating: 4,
        Training_Hours_Last_90_Days: 24,
        Absence_Days_Last_90_Days: 2,
        Months_Since_Last_Promotion: 54,
      },
    },
    {
      id: 'balanced-retained',
      label: 'Profile C · Supported & Balanced Role',
      subtitle: 'Low overtime, high satisfaction & manager support',
      profile: {
        Department: d3,
        Job_Role: roleFor(d3, 'Process Engineer'),
        Work_Location: loc('Grande Prairie'),
        Work_Arrangement: 'Field',
        Shift_Pattern: 'Day',
        Employment_Type: 'Permanent',
        Annual_Salary_CAD: 138000,
        Tenure_Months: 96,
        Overtime_Hours_Last_30_Days: 6,
        Workload_Score: 2,
        Job_Satisfaction_Score: 5,
        Work_Life_Balance_Score: 4,
        Manager_Support_Score: 5,
        Engagement_Score: 92,
        Performance_Rating: 4,
        Training_Hours_Last_90_Days: 44,
        Absence_Days_Last_90_Days: 1,
        Months_Since_Last_Promotion: 14,
      },
    },
  ];
}

export const AttritionSimulator: React.FC<AttritionSimulatorProps> = ({
  bundle,
  suite,
}) => {
  const presets = useMemo(() => buildSamplePresets(bundle), [bundle]);
  const [activePresetId, setActivePresetId] = useState<string>(presets[0].id);
  const [profile, setProfile] = useState<SimulatorProfile>(presets[0].profile);
  const [showDefaults, setShowDefaults] = useState<boolean>(false);

  // Committed prediction result (updated when clicking "Predict Employee Attrition" or choosing a preset)
  const [result, setResult] = useState<IndividualSimulationResult>(() =>
    simulateIndividualProfile(suite, presets[0].profile)
  );
  const [predictedProfile, setPredictedProfile] = useState<SimulatorProfile>(presets[0].profile);
  const [isDirty, setIsDirty] = useState<boolean>(false);

  // Gemini plain-language explanation state
  const [aiExp, setAiExp] = useState<SimulatorAiExplanation | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Re-run prediction cleanly when dataset reloads
  useEffect(() => {
    const fresh = simulateIndividualProfile(suite, profile);
    setResult(fresh);
    setPredictedProfile(profile);
    setIsDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suite]);

  const rolesForSelectedDept = useMemo(() => {
    return (
      bundle.uniqueValues.rolesByDepartment[profile.Department] ??
      bundle.uniqueValues.jobRoles
    );
  }, [bundle.uniqueValues, profile.Department]);

  const fetchAiExplanation = useCallback(
    async (prof: SimulatorProfile, simRes: IndividualSimulationResult) => {
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await fetch('/api/insights/simulator-explanation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profile: prof, prediction: simRes }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Request failed (${res.status})`);
        }
        setAiExp(data);
      } catch (err) {
        setAiError(
          err instanceof Error ? err.message : 'Unable to generate AI explanation.'
        );
      } finally {
        setAiLoading(false);
      }
    },
    []
  );

  const handleRunPrediction = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const simRes = simulateIndividualProfile(suite, profile);
    setResult(simRes);
    setPredictedProfile(profile);
    setIsDirty(false);
    fetchAiExplanation(profile, simRes);
  };

  const handleSelectPreset = (preset: SamplePreset) => {
    setActivePresetId(preset.id);
    setProfile(preset.profile);
    const simRes = simulateIndividualProfile(suite, preset.profile);
    setResult(simRes);
    setPredictedProfile(preset.profile);
    setIsDirty(false);
    setAiExp(null);
    setAiError(null);
  };

  const updateField = <K extends keyof SimulatorProfile>(
    key: K,
    value: SimulatorProfile[K]
  ) => {
    setActivePresetId('custom');
    setIsDirty(true);
    setProfile((prev) => {
      if (key === 'Department') {
        const deptStr = String(value);
        const deptRoles = bundle.uniqueValues.rolesByDepartment[deptStr] ?? [];
        const nextRole = deptRoles.includes(prev.Job_Role)
          ? prev.Job_Role
          : deptRoles[0] ?? prev.Job_Role;
        return { ...prev, Department: deptStr, Job_Role: nextRole };
      }
      return { ...prev, [key]: value };
    });
  };

  // Animated circular gauge math
  const gaugeRadius = 76;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const clampedProb = Math.max(0, Math.min(1, result.prob90));
  const strokeDashoffset = gaugeCircumference * (1 - clampedProb);

  const gaugeColor =
    result.outlookTier === 'Low Risk'
      ? '#10B981'
      : result.outlookTier === 'Moderate Risk'
        ? '#F59E0B'
        : result.outlookTier === 'Elevated Risk'
          ? '#FF6B00'
          : '#DC2626';

  const maxAbsContribution = Math.max(
    0.4,
    ...result.topRiskDrivers.map((d) => Math.abs(d.contribution)),
    ...result.topProtectiveDrivers.map((d) => Math.abs(d.contribution))
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171717] dark:text-[#F5F5F7] text-balance">
            Employee Attrition Simulator
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Test how working conditions influence 30-, 60-, and 90-day attrition probabilities for hypothetical profiles using the trained preprocessing and logistic regression pipeline.
          </p>
        </div>
      </div>

      {/* Ethical Governance Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-neutral-200 bg-white p-4 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-[#16161A] dark:text-neutral-300">
        <ShieldAlert className="h-4 w-4 text-[#FF6B00] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#171717] dark:text-neutral-100">
            Hypothetical Simulation &amp; Responsible Use:
          </span>{' '}
          This simulator is designed exclusively for hypothetical employee profiles, workforce planning, and educational demonstrations. It must never be used to rank identifiable employees or inform adverse employment decisions.
        </div>
      </div>

      {/* 3 Preloaded Sample Profiles */}
      <section aria-label="Preloaded Hypothetical Profiles">
        <div className="mb-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
          Preloaded Demonstration Profiles
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {presets.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset)}
                className={`rounded-xl border p-3.5 text-left transition-all ${
                  isActive
                    ? 'border-[#FF6B00] bg-[#FFF0E5]/60 dark:bg-[#FF6B00]/10'
                    : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#16161A] dark:hover:border-neutral-700'
                }`}
              >
                <div className="text-xs font-bold text-[#171717] dark:text-[#F5F5F7]">
                  {preset.label}
                </div>
                <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  {preset.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 2-Column Workspace: Profile Input Form + Live Prediction Results */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left: Hypothetical Employee Profile Form */}
        <form
          onSubmit={handleRunPrediction}
          className="xl:col-span-5 rounded-xl border border-neutral-200 bg-white p-5 space-y-5 dark:border-neutral-800 dark:bg-[#16161A]"
        >
          <div>
            <h2 className="text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
              Hypothetical Profile Inputs
            </h2>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Modify working conditions and click Predict to recalculate probabilities.
            </p>
          </div>

          {/* Organizational Attributes */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="sim-dept"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Department
              </label>
              <select
                id="sim-dept"
                value={profile.Department}
                onChange={(e) => updateField('Department', e.target.value)}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
              >
                {bundle.uniqueValues.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-role"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Job Role
              </label>
              <select
                id="sim-role"
                value={profile.Job_Role}
                onChange={(e) => updateField('Job_Role', e.target.value)}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
              >
                {rolesForSelectedDept.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-loc"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Work Location
              </label>
              <select
                id="sim-loc"
                value={profile.Work_Location}
                onChange={(e) => updateField('Work_Location', e.target.value)}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
              >
                {bundle.uniqueValues.workLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-shift"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Shift Pattern
              </label>
              <select
                id="sim-shift"
                value={profile.Shift_Pattern}
                onChange={(e) => updateField('Shift_Pattern', e.target.value)}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 text-xs font-medium text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
              >
                {bundle.uniqueValues.shiftPatterns.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Numeric Inputs: Salary, Tenure, Overtime */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 border-t border-neutral-100 pt-4 dark:border-neutral-800">
            <div>
              <label
                htmlFor="sim-salary"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Annual Salary (CAD)
              </label>
              <input
                id="sim-salary"
                type="number"
                min={45000}
                max={300000}
                step={1000}
                value={profile.Annual_Salary_CAD}
                onChange={(e) =>
                  updateField('Annual_Salary_CAD', Math.max(0, Number(e.target.value)))
                }
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="sim-tenure"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Tenure (Months)
              </label>
              <input
                id="sim-tenure"
                type="number"
                min={1}
                max={360}
                step={1}
                value={profile.Tenure_Months}
                onChange={(e) =>
                  updateField('Tenure_Months', Math.max(0, Number(e.target.value)))
                }
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="sim-ot"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Monthly Overtime (Hrs)
              </label>
              <input
                id="sim-ot"
                type="number"
                min={0}
                max={60}
                step={1}
                value={profile.Overtime_Hours_Last_30_Days}
                onChange={(e) =>
                  updateField(
                    'Overtime_Hours_Last_30_Days',
                    Math.max(0, Math.min(60, Number(e.target.value)))
                  )
                }
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
              />
            </div>
          </div>

          {/* Core Experience Sliders (1-5) */}
          <div className="space-y-3.5 border-t border-neutral-100 pt-4 dark:border-neutral-800">
            {[
              {
                key: 'Overtime_Hours_Last_30_Days' as const,
                label: 'Monthly Overtime Quick Slider',
                min: 0,
                max: 40,
                step: 1,
                format: (v: number) => `${v} hrs`,
              },
              {
                key: 'Workload_Score' as const,
                label: 'Workload Score (1 = Light, 5 = Heavy)',
                min: 1,
                max: 5,
                step: 1,
                format: (v: number) => `${v} / 5`,
              },
              {
                key: 'Job_Satisfaction_Score' as const,
                label: 'Job Satisfaction (1 = Very Low, 5 = Very High)',
                min: 1,
                max: 5,
                step: 1,
                format: (v: number) => `${v} / 5`,
              },
              {
                key: 'Work_Life_Balance_Score' as const,
                label: 'Work-Life Balance Score',
                min: 1,
                max: 5,
                step: 1,
                format: (v: number) => `${v} / 5`,
              },
              {
                key: 'Manager_Support_Score' as const,
                label: 'Management Support Score',
                min: 1,
                max: 5,
                step: 1,
                format: (v: number) => `${v} / 5`,
              },
            ].map((s) => (
              <div key={s.key}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    {s.label}
                  </span>
                  <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                    {s.format(profile[s.key])}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={profile[s.key]}
                  onChange={(e) => updateField(s.key, Number(e.target.value))}
                  className="forge-slider mt-1.5 w-full"
                />
              </div>
            ))}
          </div>

          {/* Engagement, Performance, Training, Promotion Gap */}
          <div className="grid grid-cols-2 gap-3.5 border-t border-neutral-100 pt-4 dark:border-neutral-800">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label
                  htmlFor="sim-engage"
                  className="font-medium text-neutral-700 dark:text-neutral-300"
                >
                  Engagement (0–100)
                </label>
                <span className="font-mono text-[#FF6B00] font-semibold">
                  {profile.Engagement_Score}
                </span>
              </div>
              <input
                id="sim-engage"
                type="range"
                min={0}
                max={100}
                step={1}
                value={profile.Engagement_Score}
                onChange={(e) => updateField('Engagement_Score', Number(e.target.value))}
                className="forge-slider mt-1.5 w-full"
              />
            </div>

            <div>
              <label
                htmlFor="sim-perf"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Performance Rating (1–5)
              </label>
              <select
                id="sim-perf"
                value={profile.Performance_Rating}
                onChange={(e) => updateField('Performance_Rating', Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
              >
                {[1, 2, 3, 4, 5].map((r) => (
                  <option key={r} value={r}>
                    {r} / 5
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-train"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Training Hours (90d)
              </label>
              <input
                id="sim-train"
                type="number"
                min={0}
                max={120}
                step={1}
                value={profile.Training_Hours_Last_90_Days}
                onChange={(e) =>
                  updateField(
                    'Training_Hours_Last_90_Days',
                    Math.max(0, Number(e.target.value))
                  )
                }
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="sim-promo"
                className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
              >
                Months Since Promotion
              </label>
              <input
                id="sim-promo"
                type="number"
                min={0}
                max={180}
                step={1}
                value={profile.Months_Since_Last_Promotion}
                onChange={(e) =>
                  updateField(
                    'Months_Since_Last_Promotion',
                    Math.max(0, Number(e.target.value))
                  )
                }
                className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2.5 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
              />
            </div>
          </div>

          {/* Transparent Editable Model Defaults */}
          <div className="border-t border-neutral-100 pt-3 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setShowDefaults((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-neutral-600 hover:text-[#171717] dark:text-neutral-400 dark:hover:text-neutral-200"
            >
              <span>
                Additional Model Inputs ({profile.Work_Arrangement} · {profile.Employment_Type} ·{' '}
                {profile.Absence_Days_Last_90_Days}d absences)
              </span>
              {showDefaults ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {showDefaults && (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="sim-arr"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                  >
                    Work Arrangement
                  </label>
                  <select
                    id="sim-arr"
                    value={profile.Work_Arrangement}
                    onChange={(e) => updateField('Work_Arrangement', e.target.value)}
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2 text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
                  >
                    {bundle.uniqueValues.workArrangements.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sim-type"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                  >
                    Employment Type
                  </label>
                  <select
                    id="sim-type"
                    value={profile.Employment_Type}
                    onChange={(e) => updateField('Employment_Type', e.target.value)}
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2 text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100"
                  >
                    {bundle.uniqueValues.employmentTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="sim-abs"
                    className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1"
                  >
                    Absence Days (90d)
                  </label>
                  <input
                    id="sim-abs"
                    type="number"
                    min={0}
                    max={30}
                    step={1}
                    value={profile.Absence_Days_Last_90_Days}
                    onChange={(e) =>
                      updateField(
                        'Absence_Days_Last_90_Days',
                        Math.max(0, Number(e.target.value))
                      )
                    }
                    className="h-9 w-full rounded-lg border border-neutral-200 bg-[#F8F9FC] px-2 font-mono text-xs text-[#171717] focus:border-[#FF6B00] focus:outline-none dark:border-neutral-700 dark:bg-[#1E1E24] dark:text-neutral-100 tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Primary Orange Predict CTA */}
          <div className="pt-1">
            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#FF6B00] px-5 text-sm font-bold text-white shadow-sm transition-all hover:bg-[#FF8C42] active:scale-[0.99] whitespace-nowrap"
            >
              <Play className="h-4 w-4 fill-current" />
              Predict Employee Attrition
            </button>
            {isDirty && (
              <p className="mt-2 text-center text-xs text-[#FF6B00]">
                Inputs modified — click Predict Employee Attrition to update results.
              </p>
            )}
          </div>
        </form>

        {/* Right: Prediction Results Dashboard */}
        <div className="xl:col-span-7 space-y-5">
          {/* Circular Gauge + Retention Outlook Summary */}
          <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
            <div className="flex flex-col gap-6 md:flex-row md:items-center">
              {/* Animated SVG Circular Gauge */}
              <div className="relative flex items-center justify-center shrink-0 mx-auto md:mx-0">
                <svg width="190" height="190" viewBox="0 0 190 190" className="-rotate-90">
                  <circle
                    cx="95"
                    cy="95"
                    r={gaugeRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    className="text-neutral-100 dark:text-neutral-800"
                  />
                  <motion.circle
                    cx="95"
                    cy="95"
                    r={gaugeRadius}
                    fill="none"
                    stroke={gaugeColor}
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCircumference}
                    initial={{ strokeDashoffset: gaugeCircumference }}
                    animate={{ strokeDashoffset }}
                    transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                    90-Day Risk
                  </span>
                  <span className="font-mono text-3xl font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                    {formatPct(result.prob90)}
                  </span>
                  <span
                    className="mt-0.5 text-xs font-bold"
                    style={{ color: gaugeColor }}
                  >
                    {result.outlookTier}
                  </span>
                </div>
              </div>

              {/* Horizon Metrics & Retention Outlook */}
              <div className="flex-1 space-y-4">
                <div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    Hypothetical Profile Summary · {predictedProfile.Department} ·{' '}
                    {predictedProfile.Job_Role} · {predictedProfile.Work_Location}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-[#171717] dark:text-[#F5F5F7]">
                    Estimated 90-Day Retention Probability:{' '}
                    <span className="font-mono text-[#10B981] tabular-nums">
                      {formatPct(result.remainProb90)}
                    </span>
                  </h2>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                    90-Day Attrition 95% CI: {formatPct(result.ci90[0])} –{' '}
                    {formatPct(result.ci90[1])} · Est. Role Replacement Cost:{' '}
                    {formatCAD(Math.round(predictedProfile.Annual_Salary_CAD * 0.45))}
                  </p>
                </div>

                {/* Cumulative 30 / 60 / 90-Day Cards */}
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: 'Within 30 Days', val: result.prob30, ci: result.ci30 },
                    { label: 'Within 60 Days', val: result.prob60, ci: result.ci60 },
                    { label: 'Within 90 Days', val: result.prob90, ci: result.ci90 },
                  ].map((h) => (
                    <div
                      key={h.label}
                      className="rounded-lg border border-neutral-200 bg-[#F8F9FC] p-3 dark:border-neutral-800 dark:bg-[#1E1E24]"
                    >
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        {h.label}
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-[#171717] dark:text-[#F5F5F7] tabular-nums">
                        {h.val !== null ? formatPct(h.val) : 'N/A'}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {h.ci ? `${formatPct(h.ci[0], 0)}–${formatPct(h.ci[1], 0)}` : 'Unsupported'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Forecast Timeline & Window Probabilities */}
            {result.windowProbabilities ? (
              <div className="mt-5 border-t border-neutral-100 pt-4 dark:border-neutral-800">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs font-bold text-[#171717] dark:text-neutral-200">
                    90-Day Forecast Timeline (Consistent Interval Probabilities)
                  </div>
                  <div className="text-xs text-neutral-600 dark:text-neutral-300">
                    Most likely resignation window:{' '}
                    <span className="font-mono font-semibold text-[#FF6B00]">
                      {result.mostLikelyExitWindow}
                    </span>
                  </div>
                </div>

                {/* Animated Stacked Timeline Bar */}
                <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${result.windowProbabilities.days0to30 * 100}%` }}
                    transition={{ duration: 0.5 }}
                    style={{ backgroundColor: '#DC2626' }}
                    title={`0–30 days: ${formatPct(result.windowProbabilities.days0to30)}`}
                  />
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${result.windowProbabilities.days31to60 * 100}%` }}
                    transition={{ duration: 0.5 }}
                    style={{ backgroundColor: '#FF6B00' }}
                    title={`31–60 days: ${formatPct(result.windowProbabilities.days31to60)}`}
                  />
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${result.windowProbabilities.days61to90 * 100}%` }}
                    transition={{ duration: 0.5 }}
                    style={{ backgroundColor: '#F59E0B' }}
                    title={`61–90 days: ${formatPct(result.windowProbabilities.days61to90)}`}
                  />
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${result.windowProbabilities.remainBeyond90 * 100}%` }}
                    transition={{ duration: 0.5 }}
                    style={{ backgroundColor: '#10B981' }}
                    title={`Remain > 90 days: ${formatPct(result.windowProbabilities.remainBeyond90)}`}
                  />
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs font-mono tabular-nums">
                  <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#DC2626] shrink-0" />
                    <span>0–30d: {formatPct(result.windowProbabilities.days0to30)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#FF6B00] shrink-0" />
                    <span>31–60d: {formatPct(result.windowProbabilities.days31to60)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B] shrink-0" />
                    <span>61–90d: {formatPct(result.windowProbabilities.days61to90)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981] shrink-0" />
                    <span>Remain: {formatPct(result.windowProbabilities.remainBeyond90)}</span>
                  </div>
                </div>
                {result.monotonicAdjusted && (
                  <p className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                    Note: Separate 30/60/90-day model outputs were monotonically calibrated (p30 ≤ p60 ≤ p90) to ensure consistent interval probabilities. Exact resignation dates cannot be predicted.
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                <Info className="h-4 w-4 shrink-0" />
                <span>
                  30- and 60-day interval windows are not supported by the current dataset; only 90-day outlook is displayed.
                </span>
              </div>
            )}
          </section>

          {/* Main Workplace Factors Influencing Prediction */}
          <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
            <h3 className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">
              Main Workplace Factors Influencing This Prediction
            </h3>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              Exact log-odds contributions from the trained 90-day classifier relative to the training population baseline.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF6B00] mb-2.5">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Factors Elevating Risk
                </div>
                {result.topRiskDrivers.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    No significant risk-elevating factors detected for this profile.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {result.topRiskDrivers.map((d) => (
                      <div key={d.variable}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-700 dark:text-neutral-300">{d.label}</span>
                          <span className="font-mono font-semibold text-[#FF6B00] tabular-nums">
                            +{d.contribution.toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#FF6B00]"
                            style={{
                              width: `${Math.min(
                                100,
                                (Math.abs(d.contribution) / maxAbsContribution) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#10B981] mb-2.5">
                  <TrendingDown className="h-3.5 w-3.5" />
                  Protective Retention Factors
                </div>
                {result.topProtectiveDrivers.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    No strong protective buffers active in this profile.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {result.topProtectiveDrivers.map((d) => (
                      <div key={d.variable}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-700 dark:text-neutral-300">{d.label}</span>
                          <span className="font-mono font-semibold text-[#10B981] tabular-nums">
                            {d.contribution.toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#10B981]"
                            style={{
                              width: `${Math.min(
                                100,
                                (Math.abs(d.contribution) / maxAbsContribution) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Recommended Supportive Retention Interventions */}
          <section className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#16161A]">
            <h3 className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">
              Recommended Supportive Retention Interventions
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {result.recommendedInterventions.map((item) => (
                <div
                  key={item.title}
                  className="rounded-lg border border-neutral-200 bg-[#F8F9FC] p-3.5 dark:border-neutral-800 dark:bg-[#1E1E24]"
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#10B981] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-bold text-[#171717] dark:text-neutral-100">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-[#FF6B00]">
                        {item.targetFactor}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {item.rationale}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Plain-Business-Language AI Explanation (Gemini) */}
          <section className="rounded-xl border border-[#FF6B00]/25 bg-[#FFF0E5]/45 p-5 dark:border-[#FF6B00]/30 dark:bg-[#1D1612]">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#FF6B00] shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-[#171717] dark:text-[#F5F5F7]">
                    Plain-Business-Language AI Explanation
                  </h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Translates model probabilities and feature weights into practical management guidance.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchAiExplanation(predictedProfile, result)}
                disabled={aiLoading}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#171717] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-neutral-800 disabled:opacity-60 dark:bg-[#FF6B00] dark:hover:bg-[#FF8C42] whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                {aiLoading ? 'Explaining...' : aiExp ? 'Regenerate Explanation' : 'Explain with AI'}
              </button>
            </div>

            {aiLoading && !aiExp ? (
              <div className="mt-4 space-y-2 animate-pulse">
                <div className="h-3.5 w-5/6 rounded bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-3.5 w-3/4 rounded bg-neutral-200 dark:bg-neutral-800" />
              </div>
            ) : aiError ? (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-white/80 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            ) : aiExp ? (
              <div className="mt-4 space-y-3 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                <p className="text-sm text-[#171717] dark:text-neutral-100">
                  {aiExp.plainLanguageSummary}
                </p>
                <p>{aiExp.keyDriversExplanation}</p>
                <div className="border-t border-[#FF6B00]/15 pt-3">
                  <div className="font-bold text-[#171717] dark:text-neutral-200">
                    Supportive Adjustments to Test Next
                  </div>
                  <ul className="mt-1.5 list-disc pl-4 space-y-1">
                    {aiExp.supportiveActions.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                </div>
                <p className="italic text-neutral-500 dark:text-neutral-400">
                  {aiExp.governanceReminder}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
                Click <strong>Predict Employee Attrition</strong> or <strong>Explain with AI</strong> to generate a tailored plain-language interpretation for this hypothetical profile.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
