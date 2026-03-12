/**
 * api/generate-schedule.js
 * ---------------------------------------------------------------------------
 * POST /api/generate-schedule
 *
 * Accepts a JSON body:
 * {
 *   "subjects":   [{ "name": "Mathematics", "examDate": "2025-06-20" }],
 *   "dailyHours": 6,
 *   "style":      "Mixed"   // "Pomodoro (25/5 min)" | "Deep Work (90 min)" | "Mixed"
 * }
 *
 * Returns:
 * {
 *   "success": true,
 *   "data": {
 *     "scheduleId": "sch1",
 *     "createdAt":  "...",
 *     "summary":    { totalDays, totalSlots, subjects[] },
 *     "schedule":   [ { date, dayLabel, slots: [{ time, subject, daysLeft }] } ]
 *   }
 * }
 * ---------------------------------------------------------------------------
 */

const { handleOptions, ok, fail, missingFields } = require("../lib/helpers");
const { generateStudyPlan }                       = require("../lib/scheduleEngine");
const store                                        = require("../lib/store");

module.exports = async function handler(req, res) {
  // Handle CORS pre-flight
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return fail(res, "Method not allowed. Use POST.", 405);
  }

  // ── 1. Parse & validate request body ──────────────────────────────────
  const body = req.body || {};

  const missing = missingFields(body, ["subjects", "dailyHours"]);
  if (missing.length > 0) {
    return fail(res, `Missing required fields: ${missing.join(", ")}`);
  }

  const { subjects, dailyHours, style = "Mixed" } = body;

  if (!Array.isArray(subjects) || subjects.length === 0) {
    return fail(res, "subjects must be a non-empty array.");
  }

  for (const s of subjects) {
    if (!s.name || !s.examDate) {
      return fail(res, "Each subject must have a `name` and an `examDate` (YYYY-MM-DD).");
    }
    // Basic date validation
    if (isNaN(new Date(s.examDate).getTime())) {
      return fail(res, `Invalid examDate "${s.examDate}" for subject "${s.name}".`);
    }
  }

  const hours = Number(dailyHours);
  if (isNaN(hours) || hours < 1 || hours > 16) {
    return fail(res, "dailyHours must be a number between 1 and 16.");
  }

  const validStyles = ["Pomodoro (25/5 min)", "Deep Work (90 min)", "Mixed"];
  if (!validStyles.includes(style)) {
    return fail(res, `style must be one of: ${validStyles.join(", ")}`);
  }

  // ── 2. Generate the schedule ──────────────────────────────────────────
  const schedule = generateStudyPlan(subjects, hours, style);

  if (schedule.length === 0) {
    return fail(
      res,
      "Could not generate a schedule. Make sure exam dates are in the future.",
      422
    );
  }

  // ── 3. Persist to in-memory store (swap for DB write in production) ───
  const newRecord = {
    id:         store.nextScheduleId(),
    createdAt:  new Date().toISOString(),
    subjects,
    dailyHours: hours,
    style,
    schedule,
  };
  store.schedules.push(newRecord);

  // ── 4. Build a friendly summary for the UI ────────────────────────────
  const totalSlots = schedule.reduce((sum, day) => sum + day.slots.length, 0);
  const summary = {
    totalDays:  schedule.length,
    totalSlots,
    subjects:   subjects.map((s) => s.name),
    dateRange: {
      from: schedule[0].date,
      to:   schedule[schedule.length - 1].date,
    },
  };

  return ok(res, {
    scheduleId: newRecord.id,
    createdAt:  newRecord.createdAt,
    summary,
    schedule,
  }, 201);
};
