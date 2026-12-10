import React, { useState, useEffect, useMemo } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { FaCog, FaCoins, FaHistory, FaCheckCircle, FaInfoCircle, FaUndo, FaChartBar } from 'react-icons/fa';
import { useAuth } from '../context/useAuth';
import { callApi } from '../services/api';
import { systemSettingsQuery } from '../services/queries';
import { useQuery } from '../hooks/useQuery';
import {
  CONSECUTIVE_RESET_OPTIONS,
  MAX_CONSECUTIVE_OPTIONS,
  TOKEN_PERIOD_MONTH_OPTIONS,
  formatIsoDay,
  formatPeriodDuration,
  getResetPeriodShortLabel,
} from '../utils/settingsLabels';
import './AdminSettingsPage.css';

const DEFAULT_FORM = {
  tokenSystemStartDate: '2026-01-01',
  tokenPeriodMonths: 3,
  consecutiveResetPeriod: 'quarterly',
  breakStreakOnNotAssigned: true,
  maxConsecutiveAssignments: 3,
};

const AdminSettingsPage = () => {
  const { user } = useAuth();
  const settingsQuery = useQuery(systemSettingsQuery());

  const serverSettings = settingsQuery.data?.settings;
  const serverConfig = settingsQuery.data?.config;

  const [form, setForm] = useState(DEFAULT_FORM);
  const [liveConfig, setLiveConfig] = useState(null);
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (serverSettings && !initialized) {
      setForm({
        tokenSystemStartDate: serverSettings.tokenSystemStartDate || DEFAULT_FORM.tokenSystemStartDate,
        tokenPeriodMonths: Number(serverSettings.tokenPeriodMonths) || DEFAULT_FORM.tokenPeriodMonths,
        consecutiveResetPeriod: serverSettings.consecutiveResetPeriod || DEFAULT_FORM.consecutiveResetPeriod,
        breakStreakOnNotAssigned: Boolean(serverSettings.breakStreakOnNotAssigned),
        maxConsecutiveAssignments: Number(serverSettings.maxConsecutiveAssignments) || DEFAULT_FORM.maxConsecutiveAssignments,
      });
      setLiveConfig(serverConfig || null);
      setInitialized(true);
    }
  }, [serverSettings, serverConfig, initialized]);

  const savedSnapshot = useMemo(() => {
    if (!serverSettings) return DEFAULT_FORM;
    return {
      tokenSystemStartDate: serverSettings.tokenSystemStartDate || DEFAULT_FORM.tokenSystemStartDate,
      tokenPeriodMonths: Number(serverSettings.tokenPeriodMonths) || DEFAULT_FORM.tokenPeriodMonths,
      consecutiveResetPeriod: serverSettings.consecutiveResetPeriod || DEFAULT_FORM.consecutiveResetPeriod,
      breakStreakOnNotAssigned: Boolean(serverSettings.breakStreakOnNotAssigned),
      maxConsecutiveAssignments: Number(serverSettings.maxConsecutiveAssignments) || DEFAULT_FORM.maxConsecutiveAssignments,
    };
  }, [serverSettings]);

  const isDirty = useMemo(() => {
    return (
      form.tokenSystemStartDate !== savedSnapshot.tokenSystemStartDate ||
      Number(form.tokenPeriodMonths) !== Number(savedSnapshot.tokenPeriodMonths) ||
      form.consecutiveResetPeriod !== savedSnapshot.consecutiveResetPeriod ||
      Boolean(form.breakStreakOnNotAssigned) !== Boolean(savedSnapshot.breakStreakOnNotAssigned) ||
      Number(form.maxConsecutiveAssignments) !== Number(savedSnapshot.maxConsecutiveAssignments)
    );
  }, [form, savedSnapshot]);

  if (!user?.isAdmin) {
    return <Navigate to="/" replace />;
  }

  const activeConfig = liveConfig || serverConfig;

  const handleChange = (field, value) => {
    setSuccessMsg('');
    setErrorMsg('');
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleReset = () => {
    setSuccessMsg('');
    setErrorMsg('');
    setForm(savedSnapshot);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.tokenSystemStartDate) {
      setErrorMsg('Seleziona una data di inizio periodo valida.');
      return;
    }

    setSaving(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const response = await callApi('updateSystemSettings', {
        actorId: user.id,
        userId: user.id,
        tokenSystemStartDate: form.tokenSystemStartDate,
        tokenPeriodMonths: Number(form.tokenPeriodMonths),
        consecutiveResetPeriod: form.consecutiveResetPeriod,
        breakStreakOnNotAssigned: Boolean(form.breakStreakOnNotAssigned),
        maxConsecutiveAssignments: Number(form.maxConsecutiveAssignments),
      });

      if (response?.settings) {
        setForm({
          tokenSystemStartDate: response.settings.tokenSystemStartDate,
          tokenPeriodMonths: Number(response.settings.tokenPeriodMonths),
          consecutiveResetPeriod: response.settings.consecutiveResetPeriod,
          breakStreakOnNotAssigned: Boolean(response.settings.breakStreakOnNotAssigned),
          maxConsecutiveAssignments: Number(response.settings.maxConsecutiveAssignments),
        });
      }
      if (response?.config) {
        setLiveConfig(response.config);
      }
      setSuccessMsg(response?.message || 'Impostazioni salvate con successo.');
    } catch (err) {
      setErrorMsg(err.message || 'Errore durante il salvataggio delle impostazioni.');
    } finally {
      setSaving(false);
    }
  };

  if (settingsQuery.isLoading && !initialized) {
    return (
      <div className="loading-container">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="admin-settings-container">
      <div className="admin-settings-header">
        <div>
          <h1>
            <FaCog className="settings-title-icon" /> Impostazioni di Sistema
          </h1>
          <p className="admin-settings-subtitle">
            Configura dinamicamente il periodo del sistema a gettoni e le regole per il conteggio delle assegnazioni consecutive.
          </p>
        </div>
        <Link to="/stats" className="secondary-btn settings-stats-link">
          <FaChartBar /> Vai alle Statistiche
        </Link>
      </div>

      {settingsQuery.error && !initialized && (
        <div className="error-message">
          Impossibile caricare le impostazioni correnti: {settingsQuery.error.message}
        </div>
      )}

      {activeConfig && (
        <div className="settings-summary-banner">
          <FaInfoCircle className="summary-banner-icon" />
          <div className="summary-banner-grid">
            <div className="summary-chip">
              <span className="summary-chip-label">Periodo gettoni attivo</span>
              <strong>
                {formatIsoDay(activeConfig.periodStart)} – {formatIsoDay(activeConfig.periodEnd)}
              </strong>
              <small>
                {activeConfig.totalWorkingDays} giorni lavorativi ({formatPeriodDuration(activeConfig.tokenPeriodMonths)})
              </small>
            </div>
            <div className="summary-chip">
              <span className="summary-chip-label">Finestra consecutivi attiva</span>
              <strong>
                {activeConfig.consecutiveResetPeriod === 'never'
                  ? `Dal ${formatIsoDay(activeConfig.consecutiveWindowStart)} (mai resettata)`
                  : `${formatIsoDay(activeConfig.consecutiveWindowStart)} – ${formatIsoDay(activeConfig.consecutiveWindowEnd)}`}
              </strong>
              <small>
                Reset {getResetPeriodShortLabel(activeConfig.consecutiveResetPeriod)} · Limite {activeConfig.maxConsecutiveAssignments}
              </small>
            </div>
            <div className="summary-chip">
              <span className="summary-chip-label">Catena su &quot;Non assegnato&quot;</span>
              <strong>
                {activeConfig.breakStreakOnNotAssigned ? 'Si interrompe (reset a 0)' : 'Non si interrompe'}
              </strong>
              <small>
                {activeConfig.breakStreakOnNotAssigned
                  ? 'Una mancata assegnazione azzera la serie'
                  : 'Le assegnazioni si accumulano fino al reset periodo'}
              </small>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="admin-settings-form">
        <div className="settings-grid">
          <section className="settings-card">
            <div className="settings-card-header">
              <FaCoins className="settings-card-icon" />
              <div>
                <h2>Periodo e Gettoni</h2>
                <p>Definisce l&apos;inizio e la durata del ciclo in cui vengono ricaricati i gettoni lavorativi.</p>
              </div>
            </div>

            <div className="settings-field">
              <label htmlFor="tokenSystemStartDate">Data di inizio del periodo</label>
              <input
                id="tokenSystemStartDate"
                type="date"
                value={form.tokenSystemStartDate}
                onChange={(e) => handleChange('tokenSystemStartDate', e.target.value)}
                required
              />
              <span className="field-hint">
                I cicli del periodo vengono calcolati a partire da questa data. Le assegnazioni precedenti vengono ignorate.
              </span>
            </div>

            <div className="settings-field">
              <label htmlFor="tokenPeriodMonths">Range del periodo (durata in mesi)</label>
              <select
                id="tokenPeriodMonths"
                value={form.tokenPeriodMonths}
                onChange={(e) => handleChange('tokenPeriodMonths', Number(e.target.value))}
              >
                {TOKEN_PERIOD_MONTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Ogni utente riceve 1 gettone per giorno lavorativo (calendario Ticino) compreso nel periodo. I gettoni si ricaricano {formatPeriodDuration(form.tokenPeriodMonths)}.
              </span>
            </div>
          </section>

          <section className="settings-card">
            <div className="settings-card-header">
              <FaHistory className="settings-card-icon" />
              <div>
                <h2>Assegnazioni Consecutive</h2>
                <p>Controlla quando si azzera il contatore dei parcheggi consecutivi e come reagisce alle esclusioni.</p>
              </div>
            </div>

            <div className="settings-field">
              <label htmlFor="consecutiveResetPeriod">Periodo di reset delle assegnazioni consecutive</label>
              <select
                id="consecutiveResetPeriod"
                value={form.consecutiveResetPeriod}
                onChange={(e) => handleChange('consecutiveResetPeriod', e.target.value)}
              >
                {CONSECUTIVE_RESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Determina con quale frequenza si azzera il conteggio delle assegnazioni consecutive (es. ogni lunedì, ogni mese, ogni trimestre, ecc.).
              </span>
            </div>

            <div className="settings-field">
              <label htmlFor="maxConsecutiveAssignments">Limite massimo di assegnazioni consecutive</label>
              <select
                id="maxConsecutiveAssignments"
                value={form.maxConsecutiveAssignments}
                onChange={(e) => handleChange('maxConsecutiveAssignments', Number(e.target.value))}
              >
                {MAX_CONSECUTIVE_OPTIONS.map((num) => (
                  <option key={num} value={num}>
                    {num === 1 ? '1 assegnazione' : `${num} assegnazioni`}
                  </option>
                ))}
              </select>
              <span className="field-hint">
                Raggiunto questo numero, l&apos;utente ha priorità ridotta alla richiesta successiva (salvo posti liberi eccedenti).
              </span>
            </div>

            <div className="settings-toggle-box">
              <div className="settings-toggle-text">
                <label htmlFor="breakStreakOnNotAssigned" className="settings-toggle-title">
                  Rompi la catena dopo una &quot;Non assegnazione&quot;
                </label>
                <p className="field-hint">
                  {form.breakStreakOnNotAssigned
                    ? 'Attivo: se una richiesta risulta "Non assegnata", il contatore delle assegnazioni consecutive riparte da 0.'
                    : 'Disattivo: una richiesta "Non assegnata" NON azzera il contatore; le assegnazioni continuano a sommarsi fino al reset del periodo scelto sopra.'}
                </p>
              </div>
              <label className="switch settings-switch" aria-label="Rompi la catena dopo una non assegnazione">
                <input
                  id="breakStreakOnNotAssigned"
                  type="checkbox"
                  checked={form.breakStreakOnNotAssigned}
                  onChange={(e) => handleChange('breakStreakOnNotAssigned', e.target.checked)}
                />
                <span className="slider round"></span>
              </label>
            </div>
          </section>
        </div>

        {successMsg && (
          <div className="success-message settings-feedback" role="status">
            <FaCheckCircle /> {successMsg}
          </div>
        )}

        {errorMsg && (
          <div className="error-message settings-feedback" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="settings-actions">
          <button
            type="button"
            className="secondary-btn settings-reset-btn"
            onClick={handleReset}
            disabled={saving || !isDirty}
          >
            <FaUndo /> Ripristina
          </button>
          <button
            type="submit"
            className="submit-btn settings-save-btn"
            disabled={saving || !isDirty}
          >
            {saving ? <div className="spinner-small"></div> : 'Salva Impostazioni'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default AdminSettingsPage;
