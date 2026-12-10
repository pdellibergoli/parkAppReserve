// Popola il database locale con la simulazione dello scenario reale di dicembre 2026
// (Pasquale, Peter, Matteo, Francesco, Paolo, Maksym + 12 colleghi e 6 posti auto).
// Uso: npm run db:seed:scenario
import { hashPassword } from '../server/auth.js';
import { closePool, getPool } from '../server/db.js';
import { INITIAL_REGULATION_CONTENT, INITIAL_REGULATION_TITLE, INITIAL_REGULATION_VERSION } from '../server/regulations.js';
import { handleAction } from '../server/router.js';
import { assertLocalDatabase, runMigrations } from './lib/migrations.js';

const DEMO_PASSWORD = 'Password123!';
const SALT = 'scenario-salt';

const FEATURED_USERS = [
  { id: 'u_pasquale', firstName: 'Pasquale', lastName: 'Delli Bergoli', mail: 'pasquale@parkapp.local', isAdmin: true, color: '#DE1F3C' },
  { id: 'u_peter', firstName: 'Peter', lastName: 'D', mail: 'peter@parkapp.local', isAdmin: false, color: '#DE1F3C' },
  { id: 'u_matteo', firstName: 'Matteo', lastName: 'Rizzi', mail: 'matteo@parkapp.local', isAdmin: false, color: '#1F6FDE' },
  { id: 'u_francesco', firstName: 'Francesco', lastName: 'Bartone', mail: 'francesco@parkapp.local', isAdmin: false, color: '#1F6FDE' },
  { id: 'u_paolo', firstName: 'Paolo', lastName: 'Alten', mail: 'paolo@parkapp.local', isAdmin: false, color: '#1FA35B' },
  { id: 'u_maksym', firstName: 'Maksym', lastName: 'Nastyuk', mail: 'maksym@parkapp.local', isAdmin: false, color: '#DE1F3C' },
];

const OTHER_USERS = Array.from({ length: 12 }, (_, idx) => {
  const num = String(idx + 1).padStart(2, '0');
  const colors = ['#7A3FD1', '#1F6FDE', '#1FA35B', '#B86E00', '#DE1F3C', '#0891B2'];
  return {
    id: `u_collega_${num}`,
    firstName: 'Collega',
    lastName: num,
    mail: `collega${num}@parkapp.local`,
    isAdmin: false,
    color: colors[idx % colors.length],
  };
});

const SPACES = [
  { id: 'space_p1', number: 'P1', isFixed: true },
  { id: 'space_p2', number: 'P2', isFixed: true },
  { id: 'space_p3', number: 'P3', isFixed: true },
  { id: 'space_p4', number: 'P4', isFixed: true },
  { id: 'space_p5', number: 'P5', isFixed: false },
  { id: 'space_p6', number: 'P6', isFixed: false },
];

// Storico dicembre 2026 (21 giorni lavorativi in Ticino dal 01/12 al 31/12, escluso 08/12 e 25/12)
const REQUESTS = [
  // 6 colleghi con 0 assegnazioni (21/21 gettoni) e 6 con 1 assegnazione (20/21 gettoni) -> posizioni #1..#12
  { userId: 'u_collega_07', day: '2026-12-01', status: 'assigned', spaceId: 'space_p1', spaceNumber: 'P1' },
  { userId: 'u_collega_08', day: '2026-12-01', status: 'assigned', spaceId: 'space_p2', spaceNumber: 'P2' },
  { userId: 'u_collega_09', day: '2026-12-02', status: 'assigned', spaceId: 'space_p1', spaceNumber: 'P1' },
  { userId: 'u_collega_10', day: '2026-12-02', status: 'assigned', spaceId: 'space_p2', spaceNumber: 'P2' },
  { userId: 'u_collega_11', day: '2026-12-04', status: 'assigned', spaceId: 'space_p1', spaceNumber: 'P1' },
  { userId: 'u_collega_12', day: '2026-12-04', status: 'assigned', spaceId: 'space_p2', spaceNumber: 'P2' },

  // #13 Pasquale Delli Bergoli: 19/21 gettoni, 2 richieste, 2 assegnati, 2/3 consecutivi
  { userId: 'u_pasquale', day: '2026-12-07', status: 'assigned', spaceId: 'space_p1', spaceNumber: 'P1' },
  { userId: 'u_pasquale', day: '2026-12-09', status: 'assigned', spaceId: 'space_p1', spaceNumber: 'P1' },

  // #14 Peter D: 19/21 gettoni, 2 richieste, 2 assegnati, 2/3 consecutivi
  { userId: 'u_peter', day: '2026-12-07', status: 'assigned', spaceId: 'space_p2', spaceNumber: 'P2' },
  { userId: 'u_peter', day: '2026-12-09', status: 'assigned', spaceId: 'space_p2', spaceNumber: 'P2' },

  // #15 Matteo Rizzi: 19/21 gettoni, 2 richieste, 2 assegnati, 2/3 consecutivi (1 settimana scorsa, 1 questa)
  { userId: 'u_matteo', day: '2026-12-03', status: 'assigned', spaceId: 'space_p3', spaceNumber: 'P3' },
  { userId: 'u_matteo', day: '2026-12-09', status: 'assigned', spaceId: 'space_p3', spaceNumber: 'P3' },

  // #16 Francesco Bartone: 19/21 gettoni, 3 richieste, 2 assegnati, 1/3 consecutivi (not_assigned in mezzo)
  { userId: 'u_francesco', day: '2026-12-02', status: 'assigned', spaceId: 'space_p4', spaceNumber: 'P4' },
  { userId: 'u_francesco', day: '2026-12-04', status: 'not_assigned', spaceId: null, spaceNumber: null },
  { userId: 'u_francesco', day: '2026-12-09', status: 'assigned', spaceId: 'space_p4', spaceNumber: 'P4' },

  // #17 Paolo Alten: 16/21 gettoni, 6 richieste, 5 assegnati, 2/3 consecutivi (not_assigned il 04/12)
  { userId: 'u_paolo', day: '2026-12-01', status: 'assigned', spaceId: 'space_p5', spaceNumber: 'P5' },
  { userId: 'u_paolo', day: '2026-12-02', status: 'assigned', spaceId: 'space_p5', spaceNumber: 'P5' },
  { userId: 'u_paolo', day: '2026-12-03', status: 'assigned', spaceId: 'space_p5', spaceNumber: 'P5' },
  { userId: 'u_paolo', day: '2026-12-04', status: 'not_assigned', spaceId: null, spaceNumber: null },
  { userId: 'u_paolo', day: '2026-12-07', status: 'assigned', spaceId: 'space_p5', spaceNumber: 'P5' },
  { userId: 'u_paolo', day: '2026-12-09', status: 'assigned', spaceId: 'space_p5', spaceNumber: 'P5' },

  // #18 Maksym Nastyuk: 18/21 gettoni, 3 richieste, 3 assegnati, 3/3 LIMITE
  { userId: 'u_maksym', day: '2026-12-03', status: 'assigned', spaceId: 'space_p6', spaceNumber: 'P6' },
  { userId: 'u_maksym', day: '2026-12-07', status: 'assigned', spaceId: 'space_p6', spaceNumber: 'P6' },
  { userId: 'u_maksym', day: '2026-12-09', status: 'assigned', spaceId: 'space_p6', spaceNumber: 'P6' },

  // Richieste in attesa per domani (2026-12-11) con 4 posti fissi disponibili per testare l'assegnazione
  { userId: 'u_pasquale', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
  { userId: 'u_peter', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
  { userId: 'u_matteo', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
  { userId: 'u_francesco', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
  { userId: 'u_paolo', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
  { userId: 'u_maksym', day: '2026-12-11', status: 'pending', spaceId: null, spaceNumber: null },
];

try {
  assertLocalDatabase(process.env.DATABASE_URL);
  const db = getPool();

  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(db);

  await db.query(
    `INSERT INTO company_regulations (version, title, content, is_active, updated_at)
     VALUES ($1, $2, $3, TRUE, now())
     ON CONFLICT (version) DO NOTHING`,
    [INITIAL_REGULATION_VERSION, INITIAL_REGULATION_TITLE, INITIAL_REGULATION_CONTENT]
  );

  const allUsers = [...OTHER_USERS, ...FEATURED_USERS];
  for (const user of allUsers) {
    await db.query(
      `INSERT INTO users (id, first_name, last_name, mail, password, salt, avatar_color, is_verified, is_admin, accepted_rules_version, rules_accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, '1.0', now())`,
      [user.id, user.firstName, user.lastName, user.mail, hashPassword(DEMO_PASSWORD, SALT), SALT, user.color, user.isAdmin]
    );
  }

  for (const space of SPACES) {
    await db.query(
      'INSERT INTO parking_spaces (id, number, is_fixed) VALUES ($1, $2, $3)',
      [space.id, space.number, space.isFixed]
    );
  }

  for (const [idx, req] of REQUESTS.entries()) {
    await db.query(
      `INSERT INTO parking_requests
         (request_id, user_id, requested_date, status, assigned_parking_space_id, assigned_parking_space_number)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [`req_scen_${idx + 1}_${req.userId}`, req.userId, req.day, req.status, req.spaceId, req.spaceNumber]
    );
    if (req.status === 'assigned') {
      await db.query(
        'INSERT INTO assignment_history (user_id, assignment_date, parking_space_id) VALUES ($1, $2, $3)',
        [req.userId, req.day, req.spaceId]
      );
    }
  }

  // Configura il periodo di dicembre (21 giorni lavorativi) come nello screenshot
  await handleAction('updateSystemSettings', {
    actorId: 'u_pasquale',
    tokenSystemStartDate: '2026-12-01',
    tokenPeriodMonths: 1,
    consecutiveResetPeriod: 'quarterly',
    breakStreakOnNotAssigned: true,
    maxConsecutiveAssignments: 3,
  });

  console.log('Scenario simulato caricato nel DB locale!');
  console.log('Periodo: 01/12/2026 - 31/12/2026 (21 gettoni). Richieste pending per 11/12/2026 (4 posti fissi).');
  console.log(`Accesso Admin: pasquale@parkapp.local | Password: ${DEMO_PASSWORD}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
