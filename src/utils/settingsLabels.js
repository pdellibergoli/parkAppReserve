export const TOKEN_PERIOD_MONTH_OPTIONS = [
  { value: 1, label: '1 mese (Mensile)' },
  { value: 2, label: '2 mesi (Bimestrale)' },
  { value: 3, label: '3 mesi (Trimestrale)' },
  { value: 4, label: '4 mesi (Quadrimestrale)' },
  { value: 5, label: '5 mesi' },
  { value: 6, label: '6 mesi (Semestrale)' },
  { value: 7, label: '7 mesi' },
  { value: 8, label: '8 mesi' },
  { value: 9, label: '9 mesi' },
  { value: 10, label: '10 mesi' },
  { value: 11, label: '11 mesi' },
  { value: 12, label: '12 mesi (Annuale)' },
];

export const CONSECUTIVE_RESET_OPTIONS = [
  { value: 'weekly', label: 'Settimanale (ogni lunedì)', shortLabel: 'settimanale' },
  { value: 'biweekly', label: 'Bisettimanale (ogni 2 settimane)', shortLabel: 'bisettimanale' },
  { value: 'monthly', label: 'Mensile (1° del mese)', shortLabel: 'mensile' },
  { value: 'bimonthly', label: 'Bimestrale (ogni 2 mesi)', shortLabel: 'bimestrale' },
  { value: 'quarterly', label: 'Trimestrale (ogni 3 mesi)', shortLabel: 'trimestrale' },
  { value: 'semiannual', label: 'Semestrale (ogni 6 mesi)', shortLabel: 'semestrale' },
  { value: 'annual', label: 'Annuale (1° gennaio)', shortLabel: 'annuale' },
  { value: 'token_period', label: 'Uguale al periodo gettoni', shortLabel: 'allineato al periodo gettoni' },
  { value: 'never', label: 'Mai (dalla data di inizio)', shortLabel: 'nessun reset automatico' },
];

export const MAX_CONSECUTIVE_OPTIONS = Array.from({ length: 10 }, (_, i) => i + 1);

export function formatIsoDay(isoDay) {
  if (!isoDay || typeof isoDay !== 'string') return '';
  const match = isoDay.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDay;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatPeriodDuration(months) {
  const n = Number(months) || 3;
  return n === 1 ? 'ogni mese' : `ogni ${n} mesi`;
}

export function getResetPeriodShortLabel(resetPeriod) {
  const found = CONSECUTIVE_RESET_OPTIONS.find((opt) => opt.value === resetPeriod);
  return found ? found.shortLabel : 'trimestrale';
}

export function formatPeriodTitle(config) {
  const months = config?.tokenPeriodMonths || 3;
  const start = config?.periodStart || config?.quarterStart || '';
  const isStandardQuarter = months === 3 && /-(01|04|07|10)-01$/.test(start);
  if (isStandardQuarter) {
    return `Trimestre Q${config?.quarterNumber || 1} ${config?.year || new Date().getFullYear()}`;
  }
  return months === 1 ? 'Periodo Mensile' : `Periodo (${months} mesi)`;
}
