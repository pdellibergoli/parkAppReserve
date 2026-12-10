import { addDays, isWeekday } from './dates.js';

/**
 * Calcolo della domenica di Pasqua (calendario gregoriano) con algoritmo di Meeus/Jones/Butcher.
 * Restituisce una data a mezzanotte UTC.
 */
export function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = marzo, 4 = aprile
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

const holidaysCache = new Map();

/**
 * Restituisce una mappa (day -> nome della festività) per le 15 festività ufficiali del Cantone Ticino.
 */
export function getTicinoHolidays(year) {
  if (holidaysCache.has(year)) return holidaysCache.get(year);

  const easterDay = getEasterSunday(year);

  // Festività fisse
  const holidays = {
    [`${year}-01-01`]: 'Capodanno',
    [`${year}-01-06`]: 'Epifania',
    [`${year}-03-19`]: 'San Giuseppe',
    [`${year}-05-01`]: 'Festa del Lavoro',
    [`${year}-06-29`]: 'Santi Pietro e Paolo',
    [`${year}-08-01`]: 'Festa Nazionale Svizzera',
    [`${year}-08-15`]: 'Assunzione',
    [`${year}-11-01`]: 'Ognissanti',
    [`${year}-12-08`]: 'Immacolata Concezione',
    [`${year}-12-25`]: 'Natale',
    [`${year}-12-26`]: 'Santo Stefano',
  };

  // Festività mobili basate sulla Pasqua
  holidays[addDays(easterDay, 1)] = 'Lunedì di Pasqua';
  holidays[addDays(easterDay, 39)] = 'Ascensione';
  holidays[addDays(easterDay, 50)] = 'Lunedì di Pentecoste';
  holidays[addDays(easterDay, 60)] = 'Corpus Domini';

  holidaysCache.set(year, holidays);
  return holidays;
}

/** Verifica se una data ('yyyy-MM-dd') è un giorno festivo ufficiale nel Cantone Ticino. */
export function isTicinoHoliday(day) {
  if (!day) return false;
  const year = Number(day.slice(0, 4));
  const holidays = getTicinoHolidays(year);
  return Boolean(holidays[day]);
}

/**
 * Un giorno è lavorativo se non è sabato né domenica e non è festivo nel Cantone Ticino.
 */
export function isWorkingDay(day) {
  return isWeekday(day) && !isTicinoHoliday(day);
}

/**
 * Restituisce i limiti del trimestre che contiene `day`:
 *  - start ('yyyy-MM-dd')
 *  - end ('yyyy-MM-dd')
 *  - quarter (1..4)
 *  - year (es. 2026)
 */
export function getQuarterBounds(day) {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const quarter = Math.floor((month - 1) / 3) + 1;

  switch (quarter) {
    case 1:
      return { start: `${year}-01-01`, end: `${year}-03-31`, startDay: `${year}-01-01`, endDay: `${year}-03-31`, quarter: 1, year };
    case 2:
      return { start: `${year}-04-01`, end: `${year}-06-30`, startDay: `${year}-04-01`, endDay: `${year}-06-30`, quarter: 2, year };
    case 3:
      return { start: `${year}-07-01`, end: `${year}-09-30`, startDay: `${year}-07-01`, endDay: `${year}-09-30`, quarter: 3, year };
    case 4:
    default:
      return { start: `${year}-10-01`, end: `${year}-12-31`, startDay: `${year}-10-01`, endDay: `${year}-12-31`, quarter: 4, year };
  }
}

/**
 * Aggiunge `monthsToAdd` mesi (anche negativi) a una data 'yyyy-MM-dd',
 * limitando il giorno all'ultimo giorno valido del mese di destinazione.
 */
export function addMonthsClamped(day, monthsToAdd) {
  const [y, m, d] = day.split('-').map(Number);
  const totalMonths = (y * 12 + (m - 1)) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12; // 0..11
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  const pad = (n) => String(n).padStart(2, '0');
  return `${targetYear}-${pad(targetMonthIndex + 1)}-${pad(clampedDay)}`;
}

/**
 * Calcola i limiti del periodo di `periodMonths` mesi che contiene `day`,
 * ancorato a `anchorStartDate` (es. data di partenza del sistema a gettoni).
 * Per anchorStartDate='2026-01-01' e periodMonths=3 coincide esattamente con i trimestri solari.
 */
export function getPeriodBounds(day, anchorStartDate = '2026-01-01', periodMonths = 3) {
  const months = Math.max(1, Math.trunc(Number(periodMonths)) || 3);
  const anchor = anchorStartDate || '2026-01-01';

  const [yDay, mDay] = day.split('-').map(Number);
  const [yAnchor, mAnchor] = anchor.split('-').map(Number);
  const diffMonths = (yDay - yAnchor) * 12 + (mDay - mAnchor);
  let periodIndex = Math.floor(diffMonths / months);

  let start = addMonthsClamped(anchor, periodIndex * months);
  let nextStart = addMonthsClamped(anchor, (periodIndex + 1) * months);

  while (day < start) {
    periodIndex -= 1;
    nextStart = start;
    start = addMonthsClamped(anchor, periodIndex * months);
  }
  while (day >= nextStart) {
    periodIndex += 1;
    start = nextStart;
    nextStart = addMonthsClamped(anchor, (periodIndex + 1) * months);
  }

  const end = addDays(nextStart, -1);
  const quarterInfo = getQuarterBounds(day);

  return {
    start,
    end,
    startDay: start,
    endDay: end,
    periodIndex,
    periodMonths: months,
    year: Number(start.slice(0, 4)),
    quarter: quarterInfo.quarter,
  };
}

function dayToUtcMs(day) {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function mondayOfWeek(day) {
  const dow = new Date(dayToUtcMs(day)).getUTCDay(); // 0=Dom..6=Sab
  const offsetToMonday = (dow + 6) % 7;
  return addDays(day, -offsetToMonday);
}

/**
 * Restituisce i limiti (start, end, effectiveStart) della finestra di reset
 * delle assegnazioni consecutive contenente `day`.
 */
export function getConsecutiveResetBounds(day, resetPeriod = 'quarterly', anchorStartDate = '2026-01-01', tokenPeriodBounds = null) {
  const anchor = anchorStartDate || '2026-01-01';
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const pad = (n) => String(n).padStart(2, '0');
  const lastDayOfMonth = (y, m) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

  let start;
  let end;

  switch (resetPeriod) {
    case 'weekly': {
      start = mondayOfWeek(day);
      end = addDays(start, 6);
      break;
    }
    case 'biweekly': {
      const anchorMon = mondayOfWeek(anchor);
      const dayMon = mondayOfWeek(day);
      const diffDays = Math.round((dayToUtcMs(dayMon) - dayToUtcMs(anchorMon)) / 86400000);
      const blockIndex = Math.floor(diffDays / 14);
      start = addDays(anchorMon, blockIndex * 14);
      end = addDays(start, 13);
      break;
    }
    case 'monthly': {
      start = `${year}-${pad(month)}-01`;
      end = lastDayOfMonth(year, month);
      break;
    }
    case 'bimonthly': {
      const startMonth = Math.floor((month - 1) / 2) * 2 + 1;
      const endMonth = startMonth + 1;
      start = `${year}-${pad(startMonth)}-01`;
      end = lastDayOfMonth(year, endMonth);
      break;
    }
    case 'semiannual': {
      const isFirstHalf = month <= 6;
      start = isFirstHalf ? `${year}-01-01` : `${year}-07-01`;
      end = isFirstHalf ? `${year}-06-30` : `${year}-12-31`;
      break;
    }
    case 'annual': {
      start = `${year}-01-01`;
      end = `${year}-12-31`;
      break;
    }
    case 'token_period': {
      const bounds = tokenPeriodBounds || getPeriodBounds(day, anchor, 3);
      start = bounds.start;
      end = bounds.end;
      break;
    }
    case 'never': {
      start = anchor;
      end = '9999-12-31';
      break;
    }
    case 'quarterly':
    default: {
      const q = getQuarterBounds(day);
      start = q.start;
      end = q.end;
      break;
    }
  }

  const effectiveStart = anchor > start ? anchor : start;
  return { start, end, effectiveStart };
}

/**
 * Conta il numero di giorni lavorativi compresi tra startDay ed endDay inclusi.
 */
export function countWorkingDays(startDay, endDay) {
  if (!startDay || !endDay || startDay > endDay) return 0;
  let count = 0;
  let current = startDay;
  while (current <= endDay) {
    if (isWorkingDay(current)) count++;
    current = addDays(current, 1);
  }
  return count;
}

/**
 * Restituisce gli ultimi `count` giorni lavorativi strettamente precedenti a `targetDay`.
 */
export function getPreviousWorkingDays(targetDay, count) {
  const result = [];
  let current = addDays(targetDay, -1);
  while (result.length < count) {
    if (isWorkingDay(current)) {
      result.push(current);
    }
    current = addDays(current, -1);
  }
  return result;
}
