import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { PredictiveAnalytics } from './components/PredictiveAnalytics';
import { AttritionSimulator } from './components/AttritionSimulator';
import { loadDefaultDataset, parseUploadedCsvFile } from './data/csvLoader';
import { trainAttritionSuite } from './ml/attritionModel';
import { DatasetBundle } from './types/workforce';

type NavPage = 'executive' | 'predictive' | 'simulator';

const THEME_STORAGE_KEY = 'forge-workforce-theme';

const NAV_ITEMS: {
  id: NavPage;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'executive',
    label: 'Executive Dashboard',
    shortLabel: 'Executive',
    icon: BarChart3,
  },
  {
    id: 'predictive',
    label: 'Predictive Analytics',
    shortLabel: 'Predictive',
    icon: BrainCircuit,
  },
  {
    id: 'simulator',
    label: 'Employee Attrition Simulator',
    shortLabel: 'Simulator',
    icon: SlidersHorizontal,
  },
];

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('executive');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  // Light mode default, persisted in localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark';
    } catch {
      return false;
    }
  });

  const [bundle, setBundle] = useState<DatasetBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures in sandboxed frames
    }
  }, [isDark]);

  const fetchInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setUploadNotice(null);
    const { bundle: loaded, error } = await loadDefaultDataset();
    if (error || !loaded) {
      setLoadError(error || 'Failed to load default Forge Oil & Gas dataset.');
    } else {
      setBundle(loaded);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  // Train ML suite automatically whenever dataset updates
  const suite = useMemo(() => {
    if (!bundle) return null;
    return trainAttritionSuite(bundle);
  }, [bundle]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Allow re-uploading the same file later
    e.target.value = '';

    const { bundle: parsed, error } = await parseUploadedCsvFile(file);
    if (error || !parsed) {
      setUploadNotice({
        type: 'error',
        message: error || 'Invalid CSV file.',
      });
      return;
    }

    setBundle(parsed);
    setLoadError(null);
    setUploadNotice({
      type: 'success',
      message: `Loaded ${parsed.sourceName} (${parsed.historical.length} historical · ${parsed.current.length} active · ${parsed.recentExits.length} recent exits). Models retrained.`,
    });
  };

  const activeNavMeta = NAV_ITEMS.find((i) => i.id === activePage) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#F8F9FC] text-[#171717] dark:bg-[#0D0D0F] dark:text-[#F5F5F7] transition-colors duration-200">
      {/* Hidden CSV file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleFileSelected}
        className="hidden"
        aria-label="Upload Employee Attrition CSV"
      />

      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Sidebar — Exactly 3 Navigation Items */}
      <aside
        aria-label="Primary Navigation"
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#131317] transition-all duration-200 lg:sticky lg:top-0 lg:h-screen ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'
        } ${mobileNavOpen ? 'translate-x-0 w-[264px]' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="flex h-16 items-center justify-between border-b border-neutral-200 px-4 dark:border-neutral-800">
          <div className="flex items-center gap-3 min-w-0">
            {/* Forge Oil & Gas Emblem */}
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FF6B00] text-white">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M12.5 2.5C12.5 2.5 18 7.2 18 13C18 16.59 15.31 19.5 12 19.5C8.69 19.5 6 16.59 6 13C6 10.6 7.1 8.5 8.5 7C8.4 8.6 9.3 9.9 10.5 10.4C10 8.1 10.8 5 12.5 2.5Z"
                  fill="currentColor"
                />
                <path
                  d="M7 21.5H17"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display text-sm font-extrabold tracking-tight text-[#171717] dark:text-[#F5F5F7] truncate">
                  Forge Oil &amp; Gas
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  Workforce Intelligence · Calgary
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 lg:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links (Exactly 3 items) */}
        <nav className="flex-1 space-y-1.5 px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActivePage(item.id);
                  setMobileNavOpen(false);
                }}
                title={sidebarCollapsed ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#FFF0E5] text-[#FF6B00] dark:bg-[#FF6B00]/15 dark:text-[#FF8C42]'
                    : 'text-neutral-600 hover:bg-neutral-100 hover:text-[#171717] dark:text-neutral-400 dark:hover:bg-neutral-800/70 dark:hover:text-neutral-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-[#FF6B00]'
                      : 'text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200'
                  }`}
                />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer & Collapse Button */}
        <div className="border-t border-neutral-200 p-3 dark:border-neutral-800">
          {!sidebarCollapsed && bundle && (
            <div className="mb-3 px-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              <div className="font-medium text-neutral-700 dark:text-neutral-300 truncate">
                {bundle.sourceName}
              </div>
              <div className="font-mono tabular-nums">
                Ref {bundle.referenceDate} · {bundle.allRecords.length} rows
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-neutral-200 text-xs font-medium text-neutral-600 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-[#FF6B00] dark:hover:text-[#FF8C42]"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-neutral-200 bg-white/90 px-4 backdrop-blur-md sm:px-6 dark:border-neutral-800 dark:bg-[#131317]/90">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="hidden sm:inline font-medium text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                Forge Oil &amp; Gas
              </span>
              <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">/</span>
              <span className="font-display font-bold text-[#171717] dark:text-[#F5F5F7] truncate">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-700 dark:bg-[#1A1A20] dark:text-neutral-200 dark:hover:border-[#FF6B00] dark:hover:text-[#FF8C42] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Upload CSV</span>
            </button>

            <button
              type="button"
              onClick={fetchInitialData}
              disabled={loading}
              title="Reload default dataset and retrain models"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] disabled:opacity-50 dark:border-neutral-700 dark:bg-[#1A1A20] dark:text-neutral-200 dark:hover:border-[#FF6B00] dark:hover:text-[#FF8C42] whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition-colors hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-700 dark:bg-[#1A1A20] dark:text-neutral-200 dark:hover:border-[#FF6B00] dark:hover:text-[#FF8C42] shrink-0"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {/* Upload / Validation Feedback Banner */}
          {uploadNotice && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                uploadNotice.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              }`}
            >
              <span>{uploadNotice.message}</span>
              <button
                type="button"
                onClick={() => setUploadNotice(null)}
                aria-label="Dismiss notice"
                className="p-1 hover:opacity-75"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Dataset Warnings if any */}
          {bundle && bundle.warnings.length > 0 && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              {bundle.warnings.join(' ')}
            </div>
          )}

          {loading ? (
            <div className="space-y-4 animate-pulse py-6">
              <div className="h-7 w-72 rounded bg-neutral-200 dark:bg-neutral-800" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#16161A]"
                  />
                ))}
              </div>
              <div className="h-64 rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#16161A]" />
            </div>
          ) : loadError || !bundle || !suite ? (
            <div className="rounded-xl border border-red-200 bg-white p-8 text-center dark:border-red-900/50 dark:bg-[#16161A]">
              <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
              <h2 className="mt-3 text-base font-bold text-[#171717] dark:text-[#F5F5F7]">
                Unable to Load Workforce Dataset
              </h2>
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                {loadError || 'No valid dataset available.'}
              </p>
              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={fetchInitialData}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FF6B00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#FF8C42]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Default CSV
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-neutral-200 px-4 py-2 text-xs font-semibold text-neutral-700 hover:border-[#FF6B00] hover:text-[#FF6B00] dark:border-neutral-700 dark:text-neutral-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload CSV File
                </button>
              </div>
            </div>
          ) : (
            <>
              {activePage === 'executive' && (
                <ExecutiveDashboard bundle={bundle} suite={suite} isDark={isDark} />
              )}
              {activePage === 'predictive' && (
                <PredictiveAnalytics bundle={bundle} suite={suite} isDark={isDark} />
              )}
              {activePage === 'simulator' && (
                <AttritionSimulator bundle={bundle} suite={suite} isDark={isDark} />
              )}
            </>
          )}
        </main>

        {/* Quiet Institutional Footer */}
        <footer className="border-t border-neutral-200 px-6 py-4 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          <div className="max-w-[1440px] mx-auto flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <span>Forge Oil and Gas · Calgary, Alberta, Canada · AI Workforce Intelligence</span>
            <span>Synthetic demonstration dataset · Statistical associations do not imply causation</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
