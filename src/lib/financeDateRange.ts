import { treasuryToday } from './treasuryTransactionTime';

export function financeDateRange(preset: string, now = new Date()) {
  const today = treasuryToday(now);
  const day = new Date(today + 'T12:00:00Z');
  let start = today;
  let end = today;
  if (preset === 'ayer') {
    day.setUTCDate(day.getUTCDate() - 1);
    start = end = day.toISOString().slice(0, 10);
  } else if (preset === '7dias' || preset === '15dias' || preset === '30dias') {
    // Include today: N calendar days start N - 1 days before today.
    const offset = preset === '7dias' ? 6 : preset === '15dias' ? 14 : 29;
    day.setUTCDate(day.getUTCDate() - offset);
    start = day.toISOString().slice(0, 10);
  } else if (preset === 'semana') {
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    start = day.toISOString().slice(0, 10);
  } else if (preset === 'mes_pasado') {
    day.setUTCDate(0);
    end = day.toISOString().slice(0, 10);
    start = end.slice(0, 8) + '01';
  } else if (preset === 'mes') start = today.slice(0, 8) + '01';
  else if (preset === 'año') start = today.slice(0, 4) + '-01-01';
  return { start, end };
}
