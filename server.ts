import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clampString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // Health route
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // POST /api/insights/executive-summary
  app.post('/api/insights/executive-summary', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Please check Settings > Secrets to attach GEMINI_API_KEY.',
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }

    const scopeLabel = clampString(body.scopeLabel || 'All Forge Oil & Gas Operations', 160);
    const referenceDate = clampString(body.referenceDate || '2026-12-01', 30);
    const activeCount = safeNum(body.activeCount);
    const recentExitCount = safeNum(body.recentExitCount);
    const historicalAttritionRate = safeNum(body.historicalAttritionRate);
    const eligibleHistoricalCount = safeNum(body.eligibleHistoricalCount);
    const avgSatisfaction = safeNum(body.avgSatisfaction);
    const avgMonthlyOvertime = safeNum(body.avgMonthlyOvertime);
    const expectedDepartures90 = safeNum(body.expectedDepartures90);
    const departuresCiLow = safeNum(body.departuresCiLow);
    const departuresCiHigh = safeNum(body.departuresCiHigh);
    const expectedCostCAD = safeNum(body.expectedCostCAD);

    const topDepartments = Array.isArray(body.topDepartments)
      ? body.topDepartments.slice(0, 5).map((d: Record<string, unknown>) => ({
          department: clampString(d?.department, 60),
          attritionRate: safeNum(d?.attritionRate),
          observations: safeNum(d?.observations),
        }))
      : [];

    const topCorrelations = Array.isArray(body.topCorrelations)
      ? body.topCorrelations.slice(0, 6).map((c: Record<string, unknown>) => ({
          label: clampString(c?.label, 50),
          r: safeNum(c?.r),
        }))
      : [];

    const prompt = [
      'You are an executive people-analytics advisor for Forge Oil and Gas, headquartered in Calgary, Alberta, Canada.',
      `Reporting reference date: ${referenceDate}. Active filter scope: ${scopeLabel}.`,
      'Analyze ONLY the verified dataset metrics provided below. Do not invent numbers.',
      'Explicitly distinguish statistical association from causation, and recommend supportive, constructive workforce retention strategies (never punitive actions).',
      '',
      'Verified Metrics:',
      `- Active employees in scope: ${activeCount}`,
      `- Recent voluntary resignations (last month): ${recentExitCount}`,
      `- Historical 90-day attrition rate: ${(historicalAttritionRate * 100).toFixed(1)}% across ${eligibleHistoricalCount} eligible historical observations`,
      `- Current average job satisfaction: ${avgSatisfaction.toFixed(2)} / 5.0`,
      `- Current average monthly overtime: ${avgMonthlyOvertime.toFixed(1)} hours`,
      `- Model-forecasted 90-day expected departures: ${expectedDepartures90.toFixed(1)} (95% interval: ${departuresCiLow.toFixed(1)} to ${departuresCiHigh.toFixed(1)})`,
      `- Estimated 90-day replacement cost exposure: CAD $${Math.round(expectedCostCAD).toLocaleString('en-CA')}`,
      `- Highest historical attrition departments: ${JSON.stringify(topDepartments)}`,
      `- Strongest historical correlations with 90-day attrition (Pearson r): ${JSON.stringify(topCorrelations)}`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Produce crisp, board-ready workforce analytics commentary for an oil and gas executive team. Be accurate, concise, empathetic, and statistically rigorous.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: 'One concise executive headline summarizing the current workforce outlook (max 18 words).',
              },
              overview: {
                type: Type.STRING,
                description: '2-3 sentence summary synthesizing current risk, recent exits, and financial exposure.',
              },
              keyFindings: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 concise bullet findings grounded strictly in the provided metrics.',
              },
              recommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 actionable, supportive retention recommendations tailored to Calgary office and Alberta field teams.',
              },
              methodNote: {
                type: Type.STRING,
                description: '1 concise sentence clarifying association vs. causation and synthetic demonstration context.',
              },
            },
            required: ['headline', 'overview', 'keyFindings', 'recommendations', 'methodNote'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate executive summary.';
      const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
      res.status(status).json({
        error: `Unable to generate AI executive summary: ${msg}`,
      });
    }
  });

  // POST /api/insights/simulator-explanation
  app.post('/api/insights/simulator-explanation', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Please check Settings > Secrets to attach GEMINI_API_KEY.',
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }

    const profile = body.profile && typeof body.profile === 'object' ? body.profile : {};
    const prediction = body.prediction && typeof body.prediction === 'object' ? body.prediction : {};

    const summaryPayload = {
      department: clampString(profile.Department, 60),
      jobRole: clampString(profile.Job_Role, 60),
      workLocation: clampString(profile.Work_Location, 60),
      workArrangement: clampString(profile.Work_Arrangement, 40),
      shiftPattern: clampString(profile.Shift_Pattern, 40),
      salaryCAD: safeNum(profile.Annual_Salary_CAD),
      tenureMonths: safeNum(profile.Tenure_Months),
      overtimeHrs: safeNum(profile.Overtime_Hours_Last_30_Days),
      workloadScore: safeNum(profile.Workload_Score),
      satisfactionScore: safeNum(profile.Job_Satisfaction_Score),
      workLifeBalance: safeNum(profile.Work_Life_Balance_Score),
      managerSupport: safeNum(profile.Manager_Support_Score),
      engagementScore: safeNum(profile.Engagement_Score),
      monthsSincePromotion: safeNum(profile.Months_Since_Last_Promotion),
      prob30: prediction.prob30 !== null && prediction.prob30 !== undefined ? safeNum(prediction.prob30) : null,
      prob60: prediction.prob60 !== null && prediction.prob60 !== undefined ? safeNum(prediction.prob60) : null,
      prob90: safeNum(prediction.prob90),
      remainProb90: safeNum(prediction.remainProb90),
      mostLikelyExitWindow: clampString(prediction.mostLikelyExitWindow, 80),
      outlookTier: clampString(prediction.outlookTier, 40),
      topRiskDrivers: Array.isArray(prediction.topRiskDrivers)
        ? prediction.topRiskDrivers.slice(0, 5).map((d: Record<string, unknown>) => ({
            label: clampString(d?.label, 60),
            contribution: safeNum(d?.contribution),
          }))
        : [],
      topProtectiveDrivers: Array.isArray(prediction.topProtectiveDrivers)
        ? prediction.topProtectiveDrivers.slice(0, 4).map((d: Record<string, unknown>) => ({
            label: clampString(d?.label, 60),
            contribution: safeNum(d?.contribution),
          }))
        : [],
    };

    const prompt = [
      'Explain the following hypothetical employee attrition simulation result for Forge Oil and Gas (Calgary, Alberta) in clear, plain business language.',
      'Important governance rules:',
      '1. Refer strictly to this as a hypothetical profile for workforce planning and educational demonstration—never an identifiable individual.',
      '2. Distinguish statistical risk associations from guaranteed causal outcomes.',
      '3. Recommend supportive, constructive working-condition improvements tailored to the top drivers.',
      '4. Do not invent an exact resignation date.',
      '',
      `Simulation Input & Model Output: ${JSON.stringify(summaryPayload)}`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are a people-analytics advisor explaining ML attrition predictions clearly and responsibly to HR and operations leaders.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              plainLanguageSummary: {
                type: Type.STRING,
                description: '2-3 clear sentences explaining the 90-day retention outlook and timing probabilities.',
              },
              keyDriversExplanation: {
                type: Type.STRING,
                description: '2 sentences explaining why the model weighted the top risk and protective factors for this hypothetical profile.',
              },
              supportiveActions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 practical, supportive workplace adjustments managers could test in the simulator.',
              },
              governanceReminder: {
                type: Type.STRING,
                description: '1 concise sentence reminding that this is a hypothetical statistical estimate and not for adverse employment decisions.',
              },
            },
            required: [
              'plainLanguageSummary',
              'keyDriversExplanation',
              'supportiveActions',
              'governanceReminder',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI explanation.';
      const status = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
      res.status(status).json({
        error: `Unable to generate AI explanation: ${msg}`,
      });
    }
  });

  // Mount Vite dev server or production static files
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Forge Workforce Intelligence server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
