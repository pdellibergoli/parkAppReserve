import { toDay, today } from './dates.js';
import { AppError } from './errors.js';
import { countWorkingDays, getConsecutiveResetBounds, getPeriodBounds } from './holidays.js';

export const DEFAULT_TOKEN_START_DATE = '2026-01-01';
export const DEFAULT_TOKEN_PERIOD_MONTHS = 3;
export const DEFAULT_CONSECUTIVE_RESET_PERIOD = 'quarterly';
export const DEFAULT_BREAK_STREAK_ON_NOT_ASSIGNED = true;
export const MAX_CONSECUTIVE_ASSIGNMENTS = 3;

export const VALID_CONSECUTIVE_RESET_PERIODS = [
  'weekly',
  'biweekly',
  'monthly',
  'bimonthly',
  'quarterly',
  'semiannual',
  'annual',
  'token_period',
  'never',
];

const SETTING_KEYS = [
  'token_system_start_date',
  'token_period_months',
  'consecutive_reset_period',
  'break_streak_on_not_assigned',
  'max_consecutive_assignments',
];

function parsePositiveInt(raw, fallback, min, max) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < min || num > max) return fallback;
  return num;
}

function parseBool(raw, fallback) {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return fallback;
}

/**
 * Legge tutti i parametri di sistema configurabili dall'amministratore.
 */
export async function getSystemSettings(db) {
  const { rows } = await db.query(
    'SELECT key, value FROM system_settings WHERE key = ANY($1::text[])',
    [SETTING_KEYS]
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const rawStartDate = map.get('token_system_start_date') || DEFAULT_TOKEN_START_DATE;
  let tokenSystemStartDate = DEFAULT_TOKEN_START_DATE;
  try {
    tokenSystemStartDate = toDay(rawStartDate);
  } catch {
    tokenSystemStartDate = DEFAULT_TOKEN_START_DATE;
  }

  const rawReset = map.get('consecutive_reset_period');
  const consecutiveResetPeriod = VALID_CONSECUTIVE_RESET_PERIODS.includes(rawReset)
    ? rawReset
    : DEFAULT_CONSECUTIVE_RESET_PERIOD;

  return {
    tokenSystemStartDate,
    tokenPeriodMonths: parsePositiveInt(map.get('token_period_months'), DEFAULT_TOKEN_PERIOD_MONTHS, 1, 12),
    consecutiveResetPeriod,
    breakStreakOnNotAssigned: parseBool(map.get('break_streak_on_not_assigned'), DEFAULT_BREAK_STREAK_ON_NOT_ASSIGNED),
    maxConsecutiveAssignments: parsePositiveInt(map.get('max_consecutive_assignments'), MAX_CONSECUTIVE_ASSIGNMENTS, 1, 10),
  };
}

/**
 * Aggiorna uno o più parametri di sistema in `system_settings`.
 */
export async function updateSystemSettings(db, patch = {}) {
  const entries = [];

  const rawStart = patch.tokenSystemStartDate ?? patch.startDate;
  if (rawStart !== undefined) {
    if (!rawStart) throw new AppError('Data di partenza non valida.');
    entries.push(['token_system_start_date', toDay(rawStart)]);
  }

  if (patch.tokenPeriodMonths !== undefined) {
    const months = Number(patch.tokenPeriodMonths);
    if (!Number.isInteger(months) || months < 1 || months > 12) {
      throw new AppError('La durata del periodo deve essere un numero intero tra 1 e 12 mesi.');
    }
    entries.push(['token_period_months', String(months)]);
  }

  if (patch.consecutiveResetPeriod !== undefined) {
    if (!VALID_CONSECUTIVE_RESET_PERIODS.includes(patch.consecutiveResetPeriod)) {
      throw new AppError('Periodo di reset delle assegnazioni consecutive non valido.');
    }
    entries.push(['consecutive_reset_period', patch.consecutiveResetPeriod]);
  }

  if (patch.breakStreakOnNotAssigned !== undefined) {
    const raw = patch.breakStreakOnNotAssigned;
    if (raw !== true && raw !== false && raw !== 'true' && raw !== 'false') {
      throw new AppError('Valore non valido per l\'interruzione della serie consecutiva.');
    }
    entries.push(['break_streak_on_not_assigned', String(raw === true || raw === 'true')]);
  }

  if (patch.maxConsecutiveAssignments !== undefined) {
    const maxConsec = Number(patch.maxConsecutiveAssignments);
    if (!Number.isInteger(maxConsec) || maxConsec < 1 || maxConsec > 10) {
      throw new AppError('Il limite di assegnazioni consecutive deve essere un numero intero tra 1 e 10.');
    }
    entries.push(['max_consecutive_assignments', String(maxConsec)]);
  }

  if (entries.length === 0) {
    throw new AppError('Nessuna impostazione da aggiornare.');
  }

  for (const [key, value] of entries) {
    await db.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, value]
    );
  }

  return getSystemSettings(db);
}

/**
 * Legge la data di partenza del sistema a gettoni impostata dall'amministratore.
 */
export async function getTokenSystemStartDate(db) {
  const settings = await getSystemSettings(db);
  return settings.tokenSystemStartDate;
}

/**
 * Aggiorna la data di partenza del sistema a gettoni.
 */
export async function setTokenSystemStartDate(db, startDate) {
  const updated = await updateSystemSettings(db, { tokenSystemStartDate: startDate });
  return updated.tokenSystemStartDate;
}

/**
 * Restituisce i dettagli del periodo attivo (gettoni + finestra reset consecutivi)
 * e il totale dei giorni lavorativi nel periodo.
 */
export async function getTokenPeriodInfo(db, referenceDay = today(), settingsOverride = null) {
  const day = toDay(referenceDay);
  const settings = settingsOverride || await getSystemSettings(db);
  const configuredStartDate = settings.tokenSystemStartDate;
  const bounds = getPeriodBounds(day, configuredStartDate, settings.tokenPeriodMonths);

  // La data di inizio effettiva è la più recente tra inizio periodo e data di partenza impostata
  const effectiveStart = configuredStartDate > bounds.start ? configuredStartDate : bounds.start;

  let totalWorkingDays = 0;
  if (effectiveStart <= bounds.end) {
    totalWorkingDays = countWorkingDays(effectiveStart, bounds.end);
  }

  const streakBounds = getConsecutiveResetBounds(
    day,
    settings.consecutiveResetPeriod,
    configuredStartDate,
    bounds
  );

  return {
    referenceDay: day,
    startDate: configuredStartDate,
    configuredStartDate,
    periodStart: bounds.start,
    periodEnd: bounds.end,
    // Campi mantenuti per retrocompatibilità con l'API esistente
    quarterStart: bounds.start,
    quarterEnd: bounds.end,
    effectiveStart,
    quarterNumber: bounds.quarter,
    periodIndex: bounds.periodIndex,
    year: bounds.year,
    totalWorkingDays,
    tokenPeriodMonths: settings.tokenPeriodMonths,
    consecutiveResetPeriod: settings.consecutiveResetPeriod,
    breakStreakOnNotAssigned: settings.breakStreakOnNotAssigned,
    maxConsecutiveAssignments: settings.maxConsecutiveAssignments,
    consecutiveWindowStart: streakBounds.effectiveStart,
    consecutiveWindowEnd: streakBounds.end,
  };
}

/**
 * Calcola le statistiche dei gettoni e delle assegnazioni consecutive per tutti gli utenti
 * nel periodo di riferimento.
 */
export async function computeUserTokenStats(db, referenceDay = today()) {
  const period = await getTokenPeriodInfo(db, referenceDay);

  const { rows } = await db.query(
    `SELECT u.id,
            (SELECT count(*)::int FROM parking_requests r
              WHERE r.user_id = u.id
                AND r.requested_date BETWEEN $1 AND $2
                AND r.status = 'assigned') AS used_tokens,
            (SELECT count(*)::int FROM parking_requests r
              WHERE r.user_id = u.id
                AND r.requested_date BETWEEN $1 AND $2
                AND r.status IN ('assigned', 'not_assigned')) AS total_requests
       FROM users u`,
    [period.effectiveStart, period.periodEnd]
  );

  let streakRows = [];
  if (period.consecutiveWindowStart <= period.consecutiveWindowEnd) {
    const result = await db.query(
      `SELECT user_id, status
         FROM parking_requests
        WHERE requested_date BETWEEN $1 AND $2
          AND status IN ('assigned', 'not_assigned')
        ORDER BY user_id, requested_date DESC, request_id DESC`,
      [period.consecutiveWindowStart, period.consecutiveWindowEnd]
    );
    streakRows = result.rows;
  }

  const consecutiveByUser = new Map();
  const stoppedUsers = new Set();
  for (const row of streakRows) {
    if (period.breakStreakOnNotAssigned && stoppedUsers.has(row.user_id)) continue;
    if (row.status === 'assigned') {
      consecutiveByUser.set(row.user_id, (consecutiveByUser.get(row.user_id) || 0) + 1);
    } else if (period.breakStreakOnNotAssigned) {
      stoppedUsers.add(row.user_id);
    }
  }

  const maxConsecutive = period.maxConsecutiveAssignments;
  const stats = new Map();
  for (const { id, used_tokens, total_requests } of rows) {
    const totalTokens = period.totalWorkingDays;
    const usedTokens = used_tokens || 0;
    const remainingTokens = Math.max(0, totalTokens - usedTokens);
    const totalRequests = total_requests || 0;
    const assignmentPercentage = totalRequests > 0 ? (usedTokens / totalRequests) * 100 : 0;
    const consecutiveAssignments = consecutiveByUser.get(id) || 0;

    stats.set(id, {
      totalTokens,
      usedTokens,
      remainingTokens,
      totalRequests,
      totalAssignments: usedTokens,
      assignmentPercentage: Math.round(assignmentPercentage * 10) / 10,
      consecutiveAssignments,
      maxConsecutiveAssignments: maxConsecutive,
      hasConsecutiveLimit: consecutiveAssignments >= maxConsecutive,
      quarterNumber: period.quarterNumber,
      year: period.year,
      effectiveStart: period.effectiveStart,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      quarterEnd: period.periodEnd,
      tokenPeriodMonths: period.tokenPeriodMonths,
      consecutiveResetPeriod: period.consecutiveResetPeriod,
      breakStreakOnNotAssigned: period.breakStreakOnNotAssigned,
      consecutiveWindowStart: period.consecutiveWindowStart,
      consecutiveWindowEnd: period.consecutiveWindowEnd,
    });
  }

  return { period, stats };
}

/**
 * Calcola quante assegnazioni consecutive (o cumulative nella finestra di reset se
 * `breakStreakOnNotAssigned` è false) l'utente ha accumulato prima di `targetDay`.
 */
export async function getUserConsecutiveAssignedDays(db, userId, targetDay, periodOverride = null) {
  const day = toDay(targetDay);

  let startDay;
  let breakOnNotAssigned;
  if (periodOverride && typeof periodOverride === 'object') {
    startDay = toDay(periodOverride.consecutiveWindowStart || periodOverride.effectiveStart);
    breakOnNotAssigned = periodOverride.breakStreakOnNotAssigned ?? DEFAULT_BREAK_STREAK_ON_NOT_ASSIGNED;
  } else {
    const period = await getTokenPeriodInfo(db, day);
    startDay = typeof periodOverride === 'string' ? toDay(periodOverride) : period.consecutiveWindowStart;
    breakOnNotAssigned = period.breakStreakOnNotAssigned;
  }

  if (startDay >= day) return 0;

  const { rows } = await db.query(
    `SELECT status, requested_date
       FROM parking_requests
      WHERE user_id = $1
        AND requested_date < $2
        AND requested_date >= $3
        AND status IN ('assigned', 'not_assigned')
      ORDER BY requested_date DESC, request_id DESC`,
    [userId, day, startDay]
  );

  let consecutive = 0;
  for (const row of rows) {
    if (row.status === 'assigned') {
      consecutive++;
    } else if (breakOnNotAssigned) {
      break;
    }
  }
  return consecutive;
}
