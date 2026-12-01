import React, { useMemo } from 'react';
import { FaTrashAlt } from 'react-icons/fa';
import Modal from './Modal';
import './UserAssignmentsModal.css';

const romeDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const toRomeDay = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return romeDayFormatter.format(date);
};

const formatIsoDay = (isoDay) => {
  if (!isoDay) return '';
  const [y, m, d] = isoDay.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDay;
};

const UserAssignmentsModal = ({
  isOpen,
  onClose,
  user,
  userAssignments,
  spaceMap,
  windowDays = 30,
  periodStart,
  periodEnd,
  canDeleteUser = false,
  onDeleteUser,
}) => {
  const { startDay, endDay, filteredRequests } = useMemo(() => {
    let start = periodStart || '';
    let end = periodEnd || '';

    if (!start || !end) {
      const dEnd = new Date();
      const dStart = new Date();
      dStart.setHours(0, 0, 0, 0);
      let count = 0;
      while (count < windowDays) {
        dStart.setDate(dStart.getDate() - 1);
        const dayOfWeek = dStart.getDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) count++;
      }
      start = toRomeDay(dStart);
      end = toRomeDay(dEnd);
    }

    const processedStatuses = new Set(['assigned', 'not_assigned']);

    const filtered = [...userAssignments]
      .filter(req => {
        if (!processedStatuses.has(req.status)) return false;
        const reqDay = toRomeDay(req.requestedDate);
        return reqDay && reqDay >= start && reqDay <= end;
      })
      .sort((a, b) => new Date(b.requestedDate) - new Date(a.requestedDate));

    return { startDay: start, endDay: end, filteredRequests: filtered };
  }, [userAssignments, windowDays, periodStart, periodEnd]);

  if (!user) return null;

  const getStatusStyle = (status) => {
    switch (status) {
      case 'assigned': return { label: 'Assegnato', color: '#28a745' };
      case 'not_assigned': return { label: 'Non Assegnato', color: '#dc3545' };
      case 'pending': return { label: 'In attesa', color: '#6c757d' };
      case 'rules_not_accepted': return { label: 'Regolamento non accettato', color: '#f2994a' };
      default: return { label: status, color: '#333' };
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Storico: ${user.firstName} ${user.lastName}`}>
      <div className="user-assignments-container">
        <div className="user-summary">
           <p className="period-label">Periodo di riferimento ({windowDays} gg lavorativi):</p>
           <p className="period-dates">
             Dal <strong>{formatIsoDay(startDay)}</strong> al <strong>{formatIsoDay(endDay)}</strong>
           </p>
           
           <div className="summary-stats-grid">
             <div className="stat-box">
               <span className="stat-label">Richieste effettuate: </span>
               <span className="stat-value">{user.recentRequests ?? user.totalRequests ?? 0}</span>
             </div>
             <div className="stat-box">
               <span className="stat-label">Parcheggi ottenuti: </span>
               <span className="stat-value highlight">{user.recentAssignments ?? user.totalAssignments ?? 0}</span>
             </div>
             {user.consecutiveAssignments !== undefined && (
               <div className="stat-box">
                 <span className="stat-label">Parcheggi consecutivi: </span>
                 <span className={`stat-value ${user.hasConsecutiveLimit ? 'streak-limit-value' : ''}`}>
                   {user.consecutiveAssignments}/{user.maxConsecutiveAssignments ?? 3}
                   {user.hasConsecutiveLimit ? ' (limite raggiunto)' : ''}
                 </span>
               </div>
             )}
           </div>
        </div>
        
        {filteredRequests.length === 0 ? (
          <p className="no-data">Nessuna richiesta registrata nel periodo.</p>
        ) : (
          <ul className="assignments-list">
            {filteredRequests.map((req) => {
              const statusInfo = getStatusStyle(req.status);
              const dateObj = new Date(req.requestedDate);
              const formattedDate = dateObj.toLocaleDateString('it-IT', {
                weekday: 'short', day: '2-digit', month: '2-digit'
              });

              return (
                <li key={req.requestId || req.id} className="assignment-item">
                  <div className="req-main-info">
                    <span className="date">{formattedDate}</span>
                    <span className="status-badge" style={{ backgroundColor: statusInfo.color }}>
                      {statusInfo.label}
                    </span>
                  </div>
                  <span className="space-info">
                    {req.status === 'assigned' 
                      ? `Posto: ${req.assignedParkingSpaceNumber || (spaceMap && spaceMap.get(req.assignedParkingSpaceId)) || 'N/D'}` 
                      : '-'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {canDeleteUser && (
          <div className="modal-delete-user-row">
            <button
              type="button"
              className="modal-delete-user-btn"
              onClick={onDeleteUser}
              title="Elimina questo utente dall'applicazione"
            >
              <FaTrashAlt style={{ marginRight: '6px' }} /> Elimina questo utente
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default UserAssignmentsModal;