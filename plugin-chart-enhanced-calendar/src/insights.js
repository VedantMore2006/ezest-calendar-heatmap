const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function mean(arr) {
  return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;
}

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stdDev(arr, avg) {
  if (arr.length < 2) return 0;
  const variance = arr.reduce((s, v) => s + (v - avg) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

export function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

// Statistically richer per-day insights for a specific selected date -- computed entirely
// client-side from data already fetched for the chart, no network call.
export function computeDayInsights(dataMap, drillMap, selectedDate) {
  const selectedValue = dataMap[selectedDate];
  if (selectedValue == null) return null;

  const dates = Object.keys(dataMap).sort();
  const values = dates.map(d => dataMap[d]);

  const avg = mean(values);
  const med = median(values);
  const sd = stdDev(values, avg);
  const zScore = sd ? (selectedValue - avg) / sd : 0;

  // Same-weekday percentile: rank among only this weekday's history (not all days mixed together).
  const weekdayIdx = new Date(`${selectedDate}T00:00:00Z`).getUTCDay();
  const sameWeekdayValues = dates
    .filter(d => new Date(`${d}T00:00:00Z`).getUTCDay() === weekdayIdx)
    .map(d => dataMap[d]);
  const weekdayRank = sameWeekdayValues.filter(v => v > selectedValue).length + 1;

  // Momentum vs the trailing 7 data-days immediately before this one.
  const idx = dates.indexOf(selectedDate);
  const trailing = dates.slice(Math.max(0, idx - 7), idx).map(d => dataMap[d]);
  const trailingAvg = trailing.length ? mean(trailing) : null;
  const momentum = trailingAvg
    ? { trailingAvg, ratio: trailingAvg !== 0 ? selectedValue / trailingAvg : null, days: trailing.length }
    : null;

  // Category concentration: this day's top-category share vs the dataset's typical top-category share.
  const dayBreakdown = drillMap?.[selectedDate] || {};
  const dayEntries = Object.entries(dayBreakdown);
  let concentration = null;
  if (dayEntries.length) {
    const dayTotal = dayEntries.reduce((s, [, v]) => s + v, 0);
    const [topCategory, topVal] = dayEntries.reduce((a, b) => (b[1] > a[1] ? b : a));
    const share = dayTotal ? topVal / dayTotal : 0;

    const shareSamples = dates
      .map(d => {
        const entries = Object.entries(drillMap?.[d] || {});
        if (!entries.length) return null;
        const total = entries.reduce((s, [, v]) => s + v, 0);
        if (!total) return null;
        const top = entries.reduce((a, b) => (b[1] > a[1] ? b : a));
        return top[1] / total;
      })
      .filter(v => v != null);

    concentration = { topCategory, share, datasetAvgShare: shareSamples.length ? mean(shareSamples) : null };
  }

  return {
    weekday: WEEKDAY_NAMES[weekdayIdx],
    weekdayRank,
    weekdayTotal: sameWeekdayValues.length,
    mean: avg,
    median: med,
    zScore,
    momentum,
    concentration,
  };
}

// Pure, client-side pattern detection over dataMap ({ "YYYY-MM-DD": value }).
// No network calls -- runs entirely on data already fetched for the chart.
export function computePatterns(dataMap) {
  const dates = Object.keys(dataMap).sort();

  if (dates.length < 2) {
    return { longestStreak: null, currentStreak: null, bestWeekday: null, worstWeekday: null };
  }

  // Streaks over the sequence of days that have data, not raw calendar days --
  // consecutive strict increases/decreases in value.
  let longest = { type: null, length: 0, startDate: null, endDate: null };
  let runType = null;
  let runLength = 0;
  let runStart = dates[0];

  for (let i = 1; i < dates.length; i++) {
    const prev = dataMap[dates[i - 1]];
    const curr = dataMap[dates[i]];
    const type = curr > prev ? 'growth' : curr < prev ? 'decline' : null;

    if (type && type === runType) {
      runLength += 1;
    } else {
      runType = type;
      runLength = type ? 1 : 0;
      runStart = dates[i - 1];
    }

    if (type && runLength + 1 > longest.length) {
      longest = { type, length: runLength + 1, startDate: runStart, endDate: dates[i] };
    }
  }

  const currentStreak = runType && runLength + 1 > 1
    ? { type: runType, length: runLength + 1, startDate: runStart, endDate: dates[dates.length - 1] }
    : null;

  // Weekday averages
  const weekdaySum = Array(7).fill(0);
  const weekdayCount = Array(7).fill(0);
  dates.forEach(d => {
    const dow = new Date(d).getUTCDay();
    weekdaySum[dow] += dataMap[d];
    weekdayCount[dow] += 1;
  });
  const weekdayAvg = weekdaySum.map((sum, i) => (weekdayCount[i] ? sum / weekdayCount[i] : null));

  let bestIdx = null;
  let worstIdx = null;
  weekdayAvg.forEach((avg, i) => {
    if (avg == null) return;
    if (bestIdx === null || avg > weekdayAvg[bestIdx]) bestIdx = i;
    if (worstIdx === null || avg < weekdayAvg[worstIdx]) worstIdx = i;
  });

  return {
    longestStreak: longest.length >= 3 ? longest : null,
    currentStreak: currentStreak && currentStreak.length >= 3 ? currentStreak : null,
    bestWeekday: bestIdx !== null ? { day: DAY_NAMES[bestIdx], avg: weekdayAvg[bestIdx] } : null,
    worstWeekday: worstIdx !== null ? { day: DAY_NAMES[worstIdx], avg: weekdayAvg[worstIdx] } : null,
  };
}
