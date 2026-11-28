import type { TubeHistoryItem } from '../types/tfl.ts';

/**
 * Utility to get past N dates in 'YYYY-MM-DD' format
 */
export function getPastDates(daysCount = 7): string[] {
  const dates: string[] = [];
  const now = new Date();

  for (let i = 0; i < daysCount; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }

  return dates;
}

export function formatDayLabel(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const dateObj = new Date(year, month - 1, day);
  const todayStr = new Date().toISOString().slice(0, 10);

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  const weekday = dateObj.toLocaleDateString('en-GB', { weekday: 'short' });
  const dayMonth = dateObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  if (dateStr === todayStr) {
    return `Today (${dayMonth})`;
  }
  if (dateStr === yesterdayStr) {
    return `Yesterday (${dayMonth})`;
  }
  return `${weekday}, ${dayMonth}`;
}

/**
 * Generates realistic 7-day historical snapshots for fallback/demo
 * when the external Google Script has not yet accumulated records.
 */
export function generateRealisticSampleHistory(): TubeHistoryItem[] {
  const dates = getPastDates(7);
  const lines = [
    'Bakerloo',
    'Central',
    'Circle',
    'District',
    'Hammersmith & City',
    'Jubilee',
    'Metropolitan',
    'Northern',
    'Piccadilly',
    'Victoria',
    'Waterloo & City',
  ];

  const items: TubeHistoryItem[] = [];

  // Observation intervals during operational hours (06:00 to 23:30, every 30 mins)
  const times: string[] = [];
  for (let h = 6; h <= 23; h++) {
    const hh = String(h).padStart(2, '0');
    times.push(`${hh}:00:00`);
    times.push(`${hh}:30:00`);
  }

  dates.forEach((dateStr, dayIndex) => {
    times.forEach((timeStr) => {
      const hour = parseInt(timeStr.slice(0, 2), 10);
      const isMorningPeak = hour >= 8 && hour <= 9;
      const isEveningPeak = hour >= 17 && hour <= 18;

      lines.forEach((line) => {
        let status = 'Good Service';
        let reason = '';

        // Simulate realistic TfL network incidents
        if (line === 'Central' && dayIndex % 2 === 0 && isMorningPeak) {
          status = 'Severe Delays';
          reason = 'Central Line: Severe delays while we fix a faulty train at Holborn.';
        } else if (line === 'District' && (dayIndex === 1 || dayIndex === 4) && isEveningPeak) {
          status = 'Minor Delays';
          reason = 'District Line: Minor delays westbound due to a signal failure at Earls Court.';
        } else if (line === 'Circle' && dayIndex === 0 && hour >= 16 && hour <= 19) {
          status = 'Part Suspended';
          reason = 'Circle Line: No service anticlockwise only due to track inspection.';
        } else if (line === 'Piccadilly' && dayIndex === 3 && hour >= 11 && hour <= 13) {
          status = 'Minor Delays';
          reason = 'Piccadilly Line: Minor delays between Acton Town and Heathrow Airport.';
        } else if (line === 'Northern' && dayIndex === 2 && isEveningPeak) {
          status = 'Minor Delays';
          reason = 'Northern Line: Minor delays via Bank due to a customer incident at Camden Town.';
        }

        items.push({
          timestamp: `${dateStr}T${timeStr}Z`,
          date: dateStr,
          line,
          status,
          reason,
        });
      });
    });
  });

  return items;
}
