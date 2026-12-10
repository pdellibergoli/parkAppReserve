import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { format, addMonths, subMonths } from 'date-fns';
import { getTextColor } from '../utils/colors';
import {
  formatIsoDay,
  formatPeriodDuration,
  formatPeriodTitle,
  getResetPeriodShortLabel,
} from '../utils/settingsLabels';
import { fetchQuery, prioritiesQuery, referenceQuery, tokenConfigQuery, userHistoryQuery } from '../services/queries';
import { useQuery } from '../hooks/useQuery';
import { useAuth } from '../context/useAuth';
import { useLoading } from '../context/useLoading';
import { callApi } from '../services/api';
import UserAssignmentsModal from '../components/UserAssignmentsModal';
import Modal from '../components/Modal';
import { TokenIcon } from '../components/TokenIcon';
import { FaCog, FaCoins, FaTrashAlt } from 'react-icons/fa';
import './StatsPage.css';

const EMPTY_LIST = [];

const UserAvatar = ({ user }) => {
  const getInitials = () => {
    if (!user) return '?';
    return user.firstName && user.lastName ? `${user.firstName[0]}${user.lastName[0]}` : (user.firstName ? user.firstName[0] : 'U');
  };
  const backgroundColor = user.avatarColor || '#DE1F3C';
  const textColor = getTextColor(backgroundColor);
  return <div className="stat-avatar" style={{ backgroundColor, color: textColor }}>{getInitials()}</div>;
};

const StatsPage = () => {
  const { user: loggedInUser } = useAuth();
  const { setIsLoading } = useLoading();

  const [selectedDate, setSelectedDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  const priorities = useQuery(prioritiesQuery(selectedDate));
  const reference = useQuery(referenceQuery());
  const tokenConfig = useQuery(tokenConfigQuery(selectedDate));

  const usersWithPriority = priorities.data ?? EMPTY_LIST;
  const spaces = reference.data?.parkingSpaces ?? EMPTY_LIST;
  const config = tokenConfig.data;
  const loading = priorities.isLoading;
  const error = priorities.error && !priorities.data ? 'Impossibile caricare i dati delle statistiche.' : '';

  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedUserForModal, setSelectedUserForModal] = useState(null);
  const [assignmentsForModal, setAssignmentsForModal] = useState([]);

  // Modale admin cancellazione utente
  const [userToDelete, setUserToDelete] = useState(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const handlePromptDeleteUser = (user) => {
    setUserToDelete(user);
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    setDeletingUser(true);
    try {
      const res = await callApi('deleteUser', {
        userId: userToDelete.id,
        actorId: loggedInUser?.id,
      });
      alert(res.message || 'Utente eliminato con successo.');
      setUserToDelete(null);
      setIsDetailsModalOpen(false);
      window.location.reload();
    } catch (err) {
      alert(`Errore durante l'eliminazione dell'utente: ${err.message}`);
    } finally {
      setDeletingUser(false);
    }
  };

  const spaceMap = useMemo(() => new Map(spaces.map(s => [s.id, s.number])), [spaces]);

  const priorityWindowDays = useMemo(() => {
    return config?.totalWorkingDays || (usersWithPriority.length > 0 ? (usersWithPriority[0].totalTokens || 30) : 30);
  }, [config, usersWithPriority]);

  const totalSpaces = spaces.length || 5;

  const sortedUserStats = useMemo(() => {
    if (!usersWithPriority.length) return [];

    const stats = usersWithPriority.map(u => {
      const consecutiveAssignments = u.consecutiveAssignments ?? 0;
      const maxConsecutiveAssignments = u.maxConsecutiveAssignments ?? 3;
      const hasConsecutiveLimit = u.hasConsecutiveLimit ?? (consecutiveAssignments >= maxConsecutiveAssignments);
      return {
        user: u,
        remainingTokens: u.remainingTokens ?? 0,
        totalTokens: u.totalTokens || priorityWindowDays,
        usedTokens: u.usedTokens ?? 0,
        totalAssignments: u.totalAssignments ?? u.recentAssignments ?? 0,
        totalRequests: u.totalRequests ?? u.recentRequests ?? 0,
        consecutiveAssignments,
        maxConsecutiveAssignments,
        hasConsecutiveLimit,
        fullName: `${u.firstName} ${u.lastName || ''}`.trim()
      };
    });

    // Ordinamento: prima chi è sotto il limite di 3 consecutivi, poi chi ha più gettoni rimanenti
    const sorted = [...stats].sort((a, b) => {
      if (a.hasConsecutiveLimit !== b.hasConsecutiveLimit) {
        return a.hasConsecutiveLimit ? 1 : -1;
      }
      return b.remainingTokens - a.remainingTokens;
    });

    // Previsione della probabilità di assegnazione basata su saldo gettoni, consecutivi e posizione concorrenziale
    return sorted.map((item, index) => {
      const remaining = item.remainingTokens;
      const total = item.totalTokens;
      const higherCount = sorted.filter(s => {
        if (item.hasConsecutiveLimit) {
          return !s.hasConsecutiveLimit || s.remainingTokens > remaining;
        }
        return !s.hasConsecutiveLimit && s.remainingTokens > remaining;
      }).length;
      const tokenRatio = total > 0 ? remaining / total : 0;

      let prob;
      if (remaining <= 0) {
        prob = 10;
      } else if (higherCount < totalSpaces) {
        prob = 85 + Math.round(14 * (1 - higherCount / totalSpaces));
      } else {
        const deficit = higherCount - totalSpaces + 1;
        const base = Math.max(15, 80 - (deficit * 8));
        prob = Math.round(base * 0.7 + (tokenRatio * 100) * 0.3);
      }

      if (item.hasConsecutiveLimit && higherCount >= totalSpaces) {
        prob = Math.min(prob, 30);
      }

      const probability = Math.min(99, Math.max(5, prob));

      let levelLabel = 'Media';
      let levelClass = 'prob-medium';
      if (probability >= 80) {
        levelLabel = 'Molto Alta';
        levelClass = 'prob-very-high';
      } else if (probability >= 60) {
        levelLabel = 'Alta';
        levelClass = 'prob-high';
      } else if (probability < 35) {
        levelLabel = 'Bassa';
        levelClass = 'prob-low';
      }

      return {
        ...item,
        rank: index + 1,
        probability,
        levelLabel,
        levelClass,
      };
    });
  }, [usersWithPriority, priorityWindowDays, totalSpaces]);

  const periodMonths = config?.tokenPeriodMonths || 3;
  const maxConsecutive = config?.maxConsecutiveAssignments ?? 3;
  const consecutiveResetPeriod = config?.consecutiveResetPeriod || 'quarterly';
  const breakStreakOnNotAssigned = config?.breakStreakOnNotAssigned ?? true;

  const handlePrevPeriod = () => {
    try {
      const cur = new Date(`${selectedDate}T12:00:00`);
      const prev = subMonths(cur, periodMonths);
      setSelectedDate(format(prev, 'yyyy-MM-dd'));
    } catch {
      setSelectedDate(format(subMonths(new Date(), periodMonths), 'yyyy-MM-dd'));
    }
  };

  const handleNextPeriod = () => {
    try {
      const cur = new Date(`${selectedDate}T12:00:00`);
      const next = addMonths(cur, periodMonths);
      setSelectedDate(format(next, 'yyyy-MM-dd'));
    } catch {
      setSelectedDate(format(addMonths(new Date(), periodMonths), 'yyyy-MM-dd'));
    }
  };

  const handleCurrentPeriod = () => {
    setSelectedDate(format(new Date(), 'yyyy-MM-dd'));
  };

  const handleOpenDetailsModal = async (userData) => {
    const userId = userData.user.id;
    setSelectedUserForModal(userData.user);

    setIsLoading(true);
    try {
      const fromDate = config?.effectiveStart || userData.user?.periodInfo?.effectiveStart || '2026-01-01';
      const requests = await fetchQuery(userHistoryQuery(userId, fromDate));
      const list = Array.isArray(requests) ? requests : [];
      setAssignmentsForModal(list.filter(r => r.status === 'assigned' || r.status === 'not_assigned'));
      setIsDetailsModalOpen(true);
    } catch (err) {
      alert("Errore nel recupero dello storico utente: " + err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (loading) return <div className="loading-container"><div className="spinner"></div></div>;
  if (error) return <p className="error-message">{error}</p>;

  const periodTitle = formatPeriodTitle(config);
  const periodStartLabel = formatIsoDay(config?.periodStart || config?.quarterStart);
  const periodEndLabel = formatIsoDay(config?.periodEnd || config?.quarterEnd);
  const configuredStartLabel = formatIsoDay(config?.configuredStartDate || config?.startDate);
  const resetShortLabel = getResetPeriodShortLabel(consecutiveResetPeriod);

  return (
    <>
      <div className="stats-container">
        <h1>Statistiche e Gettoni</h1>

        <div className="priority-info-banner token-banner">
          <div className="token-banner-main">
            <FaCoins className="token-banner-icon" />
            <div className="token-banner-content">
              <div className="token-banner-header-row">
                <p className="token-banner-title">
                  <strong>Sistema a Gettoni – {periodTitle}</strong> ({periodStartLabel} – {periodEndLabel})
                </p>
                <div className="quarter-nav-controls">
                  <button
                    type="button"
                    className="quarter-nav-btn"
                    onClick={handlePrevPeriod}
                    title="Vai al periodo precedente"
                  >
                    ◀ Prec
                  </button>
                  <button
                    type="button"
                    className="quarter-nav-btn"
                    onClick={handleNextPeriod}
                    title="Vai al periodo successivo"
                  >
                    Succ ▶
                  </button>
                  <button
                    type="button"
                    className="quarter-nav-btn quarter-nav-today"
                    onClick={handleCurrentPeriod}
                    title="Torna al periodo attuale"
                  >
                    Oggi
                  </button>
                </div>
              </div>
              <div className="quarter-date-selector">
                <label htmlFor="quarterDatePicker">Data / Periodo di riferimento:</label>
                <input
                  id="quarterDatePicker"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="quarter-date-input"
                />
              </div>
              <p className="token-banner-desc">
                Ogni utente riceve 1 gettone per giorno lavorativo nel Canton Ticino (esclusi sab/dom e 15 festività ufficiali).
                Ad ogni parcheggio assegnato viene scalato 1 gettone. I gettoni si ricaricano {formatPeriodDuration(periodMonths)}.
                Chi raggiunge {maxConsecutive} {maxConsecutive === 1 ? 'parcheggio consecutivo' : 'parcheggi consecutivi'} ha priorità ridotta alla richiesta successiva (salvo posti eccedenti) — reset consecutivi: {resetShortLabel}
                {breakStreakOnNotAssigned
                  ? ', con azzeramento dopo una non assegnazione.'
                  : ', senza azzeramento dopo una non assegnazione.'}
              </p>
              <p className="token-banner-dates">
                Data di partenza configurata: <strong>{configuredStartLabel || 'Inizio anno'}</strong> | Giorni lavorativi periodo: <strong>{priorityWindowDays} gettoni</strong>.
              </p>
            </div>
          </div>
          {loggedInUser?.isAdmin && (
            <div className="token-banner-actions">
              <Link
                to="/admin-settings"
                className="admin-token-config-btn"
                style={{ textDecoration: 'none' }}
                title="Apri le impostazioni di sistema"
              >
                <FaCog /> Impostazioni Sistema
              </Link>
            </div>
          )}
        </div>

        <h2>Graduatoria Priorità (Gettoni Rimanenti)</h2>
        <p className="subtitle">
          Chi ha più gettoni rimanenti (e meno di {maxConsecutive} {maxConsecutive === 1 ? 'parcheggio consecutivo' : 'parcheggi consecutivi'}) ottiene per primo il parcheggio.
        </p>
        
        <div className="stats-grid">
          {sortedUserStats.map((userData) => {
            const canDelete = loggedInUser?.isAdmin && userData.user.id !== loggedInUser.id;
            return (
              <div key={userData.user.id} className="user-stat-card" onClick={() => handleOpenDetailsModal(userData)}>
                <div className={`card-header ${canDelete ? 'has-admin-action' : ''}`}>
                  <UserAvatar user={userData.user} />
                  <div className="user-info">
                    <div className="user-name-row">
                      <span className="user-rank-badge">#{userData.rank}</span>
                      <span className="user-name" title={userData.fullName}>{userData.fullName}</span>
                    </div>
                    <span className="user-tokens-badge">
                      <TokenIcon size={16} /> <strong>{userData.remainingTokens}</strong> <small>/ {userData.totalTokens} gettoni</small>
                    </span>
                  </div>
                  {canDelete && (
                    <button
                      type="button"
                      className="admin-delete-user-btn"
                      title={`Elimina utente ${userData.fullName}`}
                      aria-label={`Elimina utente ${userData.fullName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePromptDeleteUser(userData.user);
                      }}
                    >
                      <FaTrashAlt />
                    </button>
                  )}
                </div>

              <div className={`card-probability-card ${userData.levelClass}`} title={`Previsione probabilità di assegnazione per ${userData.fullName}: ${userData.probability}% (${userData.levelLabel})`}>
                <div className="prob-label-row">
                  <span className="prob-label-text">Probabilità:</span>
                  <span className="prob-pill">
                    <strong>{userData.probability}%</strong>
                    <span className="prob-pill-divider">•</span>
                    <span>{userData.levelLabel}</span>
                  </span>
                </div>
                <div className="prob-bar-track">
                  <div className="prob-bar-fill" style={{ width: `${Math.max(4, userData.probability)}%` }} />
                </div>
              </div>
              <div className="card-priority-details">
                <div className="priority-row">
                  <span>Richieste (periodo):</span>
                  <strong>{userData.totalRequests}</strong>
                </div>
                <div className="priority-row">
                  <span>Assegnati (periodo):</span>
                  <strong>{userData.totalAssignments}</strong>
                </div>
                <div
                  className="priority-row priority-row-streak"
                  title={
                    userData.hasConsecutiveLimit
                      ? `${userData.consecutiveAssignments} parcheggi consecutivi ottenuti: limite di ${userData.maxConsecutiveAssignments} raggiunto (reset ${resetShortLabel}). Alla prossima assegnazione avrà priorità ridotta (salvo posti eccedenti).`
                      : `${userData.consecutiveAssignments} su ${userData.maxConsecutiveAssignments} parcheggi nel conteggio consecutivo (reset ${resetShortLabel}).`
                  }
                >
                  <span>Consecutivi:</span>
                  <span
                    className={`streak-indicator ${
                      userData.hasConsecutiveLimit
                        ? 'streak-limit'
                        : userData.consecutiveAssignments > 0
                          ? 'streak-active'
                          : 'streak-zero'
                    }`}
                  >
                    <span className="streak-dots" aria-hidden="true">
                      {Array.from({ length: userData.maxConsecutiveAssignments }).map((_, dotIdx) => (
                        <span
                          key={dotIdx}
                          className={`streak-dot ${dotIdx < userData.consecutiveAssignments ? 'filled' : ''}`}
                        />
                      ))}
                    </span>
                    <strong className="streak-count">
                      {userData.consecutiveAssignments}/{userData.maxConsecutiveAssignments}
                    </strong>
                    {userData.hasConsecutiveLimit && <span className="streak-limit-tag">Limite</span>}
                  </span>
                </div>
              </div>
              <div className="card-body">
                <p className="click-details-text">Clicca per storico completo</p>
              </div>
            </div>
            );
          })}
        </div>
      </div>

      <UserAssignmentsModal
        isOpen={isDetailsModalOpen}
        onClose={() => setIsDetailsModalOpen(false)}
        user={selectedUserForModal}
        userAssignments={assignmentsForModal}
        spaceMap={spaceMap}
        windowDays={priorityWindowDays}
        periodStart={config?.effectiveStart || selectedUserForModal?.periodInfo?.effectiveStart}
        periodEnd={config?.periodEnd || config?.quarterEnd || selectedUserForModal?.periodInfo?.periodEnd || selectedUserForModal?.periodInfo?.quarterEnd}
        canDeleteUser={loggedInUser?.isAdmin && selectedUserForModal?.id !== loggedInUser?.id}
        onDeleteUser={() => {
          setIsDetailsModalOpen(false);
          handlePromptDeleteUser(selectedUserForModal);
        }}
      />

      {userToDelete && (
        <Modal
          isOpen={Boolean(userToDelete)}
          onClose={() => !deletingUser && setUserToDelete(null)}
          title="Elimina Utente"
        >
          <div className="delete-user-modal-content">
            <p>
              Sei sicuro di voler eliminare l&apos;utente <strong>{userToDelete.firstName} {userToDelete.lastName || ''}</strong> ({userToDelete.mail})?
            </p>
            <div className="delete-user-warning">
              ⚠️ <strong>Attenzione:</strong> Questa operazione è definitiva e irreversibile. L&apos;account verrà rimosso dall&apos;applicazione, tutte le sue richieste future verranno cancellate e gli eventuali posti già assegnati verranno riallocati ad altri colleghi.
            </div>
            <div className="modal-actions-row">
              <button
                type="button"
                className="cancel-btn"
                onClick={() => setUserToDelete(null)}
                disabled={deletingUser}
              >
                Annulla
              </button>
              <button
                type="button"
                className="danger-btn"
                onClick={handleConfirmDeleteUser}
                disabled={deletingUser}
              >
                {deletingUser ? <div className="spinner-small"></div> : 'Elimina definitivamente'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
};

export default StatsPage;