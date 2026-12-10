import { CONFIG } from './config.js';
import { addDays, currentHour, formatDay, today } from './dates.js';
import { sendFailureEmail, sendRulesNotAcceptedEmail, sendSuccessEmail } from './emails.js';
import { AppError } from './errors.js';
import { getActiveRegulation } from './regulations.js';
import { computeUserTokenStats, getUserConsecutiveAssignedDays, MAX_CONSECUTIVE_ASSIGNMENTS } from './tokens.js';

export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Statistiche di priorità per utente nel trimestre corrente (retrocompatibilità).
 */
export async function computePriorityStats(db, referenceDay = today()) {
  const { stats } = await computeUserTokenStats(db, referenceDay);
  return stats;
}

/**
 * Assegnazione in base ai gettoni e al limite dei 3 giorni consecutivi:
 * 1. Ottiene il parcheggio chi ha più gettoni.
 * 2. Se ci sono più persone con lo stesso numero di gettoni si va in modo random.
 * 3. Un utente non può ottenere più di 3 parcheggi consecutivi a meno che ci siano
 *    più parcheggi vuoti rispetto alle prenotazioni (non vogliamo lasciare parcheggi inutilizzati).
 */
export async function sortByPriority(db, requests, day = today(), availableSpacesCount = null) {
  if (requests.length <= 1) return requests;

  const { period, stats } = await computeUserTokenStats(db, day);
  const maxConsecutive = period.maxConsecutiveAssignments ?? MAX_CONSECUTIVE_ASSIGNMENTS;

  const enriched = await Promise.all(
    requests.map(async (req) => {
      const remainingTokens = stats.get(req.user_id)?.remainingTokens ?? 0;
      const consecutiveDays = await getUserConsecutiveAssignedDays(db, req.user_id, day, period);
      return {
        ...req,
        _remainingTokens: remainingTokens,
        _consecutiveDays: consecutiveDays,
        _hasStreak: consecutiveDays >= maxConsecutive,
      };
    })
  );

  const spacesCount = availableSpacesCount !== null
    ? availableSpacesCount
    : (await getAvailableSpacesForDate(db, day)).length;

  const sortGroup = (list) => shuffle(list).sort((a, b) => b._remainingTokens - a._remainingTokens);

  // Se ci sono abbastanza posti per tutte le richieste, non si applica la penalità di serie consecutiva
  if (spacesCount >= enriched.length) {
    return sortGroup(enriched);
  }

  // Altrimenti chi ha meno di 3 giorni consecutivi ha la precedenza
  const regular = enriched.filter((r) => !r._hasStreak);
  const streak = enriched.filter((r) => r._hasStreak);

  return [...sortGroup(regular), ...sortGroup(streak)];
}

export async function getSpace(db, spaceId) {
  const { rows } = await db.query('SELECT * FROM parking_spaces WHERE id = $1', [spaceId]);
  return rows[0];
}

export async function getRequest(db, requestId) {
  const { rows } = await db.query('SELECT * FROM parking_requests WHERE request_id = $1', [requestId]);
  return rows[0];
}

/** Il posto è utilizzabile quel giorno? Fissi: salvo disabilitazioni. Non fissi: solo se resi disponibili. */
export async function isSpaceUsableOn(db, space, day) {
  if (!space) return false;
  const { rows } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM temporary_availability WHERE parking_space_id = $1 AND available_date = $2) AS avail,
            EXISTS (SELECT 1 FROM temporary_unavailability WHERE parking_space_id = $1 AND unavailable_date = $2) AS unavail`,
    [space.id, day]
  );
  return space.is_fixed ? !rows[0].unavail : rows[0].avail;
}

export async function getAvailableSpacesForDate(db, day) {
  const { rows } = await db.query(
    `SELECT s.* FROM parking_spaces s
      WHERE (s.is_fixed OR EXISTS (
              SELECT 1 FROM temporary_availability a
               WHERE a.parking_space_id = s.id AND a.available_date = $1))
        AND NOT EXISTS (
              SELECT 1 FROM temporary_unavailability u
               WHERE u.parking_space_id = s.id AND u.unavailable_date = $1)
        AND NOT EXISTS (
              SELECT 1 FROM parking_requests r
               WHERE r.assigned_parking_space_id = s.id AND r.requested_date = $1 AND r.status = 'assigned')
      ORDER BY s.is_fixed DESC, s.seq`,
    [day]
  );
  return rows;
}

export async function updateRequestStatus(db, requestId, status, spaceId = null, spaceNumber = null) {
  await db.query(
    `UPDATE parking_requests
        SET status = $2, assigned_parking_space_id = $3, assigned_parking_space_number = $4
      WHERE request_id = $1`,
    [requestId, status, spaceId, spaceNumber]
  );
}

export async function addToHistory(db, userId, day, spaceId) {
  await db.query(
    'INSERT INTO assignment_history (user_id, assignment_date, parking_space_id) VALUES ($1, $2, $3)',
    [userId, day, spaceId]
  );
}

export async function removeFromHistory(db, userId, day) {
  await db.query(
    `DELETE FROM assignment_history WHERE id = (
       SELECT id FROM assignment_history
        WHERE user_id = $1 AND assignment_date = $2 ORDER BY id DESC LIMIT 1)`,
    [userId, day]
  );
}

export async function clearHistoryForDate(db, day) {
  await db.query('DELETE FROM assignment_history WHERE assignment_date = $1', [day]);
}

/** Aggiorna la richiesta, registra nello storico, invia l'email. */
export async function assignParking(ctx, request, space) {
  const activeReg = await getActiveRegulation(ctx.db);
  const { rows } = await ctx.db.query('SELECT accepted_rules_version FROM users WHERE id = $1', [request.user_id]);
  if (!rows[0] || rows[0].accepted_rules_version !== activeReg?.version) {
    throw new AppError("L'utente non ha accettato il regolamento aziendale e non può ricevere un'assegnazione.");
  }

  await updateRequestStatus(ctx.db, request.request_id, 'assigned', space.id, space.number);
  await addToHistory(ctx.db, request.user_id, request.requested_date, space.id);
  await sendSuccessEmail(ctx, request.user_id, request.requested_date, space.number);
}

export async function checkOverbookingForDate(db, day) {
  const { rows } = await db.query(
    `SELECT
       (SELECT count(*)::int FROM parking_requests
         WHERE requested_date = $1 AND status <> 'cancelled_by_user') AS requests,
       (SELECT count(*)::int FROM parking_spaces s
         WHERE s.is_fixed AND NOT EXISTS (
           SELECT 1 FROM temporary_unavailability u
            WHERE u.parking_space_id = s.id AND u.unavailable_date = $1)) AS fixed,
       (SELECT count(DISTINCT parking_space_id)::int FROM temporary_availability
         WHERE available_date = $1) AS temp`,
    [day]
  );
  const { requests, fixed, temp } = rows[0];
  return requests > fixed + temp;
}

export async function findBestCandidate(db, day, excludeUserId = null) {
  const activeReg = await getActiveRegulation(db);
  const { rows } = await db.query(
    `SELECT r.* FROM parking_requests r
       JOIN users u ON u.id = r.user_id
      WHERE r.requested_date = $1 AND r.status IN ('not_assigned', 'pending')
        AND r.user_id IS DISTINCT FROM $2
        AND u.accepted_rules_version = $3`,
    [day, excludeUserId, activeReg?.version]
  );
  if (rows.length === 0) return null;
  return (await sortByPriority(db, rows, day, 1))[0];
}

/** Motore di assegnazione: richieste pending del giorno, in ordine di priorità. */
export async function processRequestsForDate(ctx, day) {
  const activeReg = await getActiveRegulation(ctx.db);
  const { rows: pending } = await ctx.db.query(
    `SELECT r.*, u.accepted_rules_version
       FROM parking_requests r
       JOIN users u ON u.id = r.user_id
      WHERE r.status = 'pending' AND r.requested_date = $1`,
    [day]
  );
  if (pending.length === 0) {
    console.log(`Nessuna richiesta 'pending' per ${formatDay(day)}.`);
    return { assigned: 0, failed: 0 };
  }

  const eligible = pending.filter((r) => r.accepted_rules_version === activeReg?.version);
  const ineligible = pending.filter((r) => r.accepted_rules_version !== activeReg?.version);

  const spaces = await getAvailableSpacesForDate(ctx.db, day);
  const ordered = await sortByPriority(ctx.db, eligible, day, spaces.length);

  let assigned = 0;
  let failed = 0;
  let unaccepted = 0;
  for (const [i, request] of ordered.entries()) {
    if (i < spaces.length) {
      await assignParking(ctx, request, spaces[i]);
      assigned++;
    } else {
      await updateRequestStatus(ctx.db, request.request_id, 'not_assigned');
      await sendFailureEmail(ctx, request.user_id, day);
      failed++;
    }
  }

  for (const request of ineligible) {
    await updateRequestStatus(ctx.db, request.request_id, 'rules_not_accepted');
    await sendRulesNotAcceptedEmail(ctx, request.user_id, day);
    unaccepted++;
  }

  console.log(`Assegnazione ${formatDay(day)}: ${assigned} assegnati, ${failed} non assegnati, ${unaccepted} regolamento non accettato.`);
  return { assigned, failed };
}

export async function assignToBestCandidate(ctx, spaceId, day) {
  const candidate = await findBestCandidate(ctx.db, day);
  if (!candidate) return;
  const space = await getSpace(ctx.db, spaceId);
  if (space) await assignParking(ctx, candidate, space);
}

/** Dopo l'orario di assegnazione, un posto reso disponibile per domani va subito a chi è in attesa. */
export async function handleInstantReassignment(ctx, spaceId, day) {
  if (currentHour() < CONFIG.ASSIGNMENT_HOUR) return;
  if (day !== addDays(today(), 1)) return;
  await assignToBestCandidate(ctx, spaceId, day);
}
