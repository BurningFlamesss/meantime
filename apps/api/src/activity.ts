import type { ExperienceActivity, ExperienceActivityDay } from "@meantime/shared";

export const ACTIVITY_DAYS = 30;
export const ACTIVITY_CELLS = 7 * 24;

export interface DailyActivityRow {
  day: string;
  views: number | string;
  earnedMicro: number | string;
}

export interface HourlyActivityRow {
  /** ISO weekday: Monday = 1 … Sunday = 7. */
  dow: number | string;
  hour: number | string;
  views7: number | string;
  views30: number | string;
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Turns sparse SQL aggregates into fixed-shape chart series. Postgres returns
 * counts and bigint sums as strings, and only emits days/hours that had views,
 * so the gaps are filled here rather than with generate_series.
 */
export function buildActivity(
  dailyRows: readonly DailyActivityRow[],
  hourlyRows: readonly HourlyActivityRow[],
  now: number = Date.now(),
): ExperienceActivity {
  const byDay = new Map(dailyRows.map((row) => [row.day, row]));
  const daily: ExperienceActivityDay[] = [];
  for (let offset = ACTIVITY_DAYS - 1; offset >= 0; offset -= 1) {
    const day = utcDay(now - offset * 86_400_000);
    const row = byDay.get(day);
    daily.push({
      day,
      views: row ? Number(row.views) || 0 : 0,
      earnedMicro: row ? Number(row.earnedMicro) || 0 : 0,
    });
  }

  const hourly7 = new Array<number>(ACTIVITY_CELLS).fill(0);
  const hourly30 = new Array<number>(ACTIVITY_CELLS).fill(0);
  for (const row of hourlyRows) {
    const dow = Number(row.dow);
    const hour = Number(row.hour);
    if (!Number.isInteger(dow) || dow < 1 || dow > 7) continue;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    const cell = (dow - 1) * 24 + hour;
    hourly7[cell] = Number(row.views7) || 0;
    hourly30[cell] = Number(row.views30) || 0;
  }
  return { daily, hourly7, hourly30 };
}
