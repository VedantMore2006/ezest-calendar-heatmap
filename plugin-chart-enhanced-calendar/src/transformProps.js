// ISO week key, e.g. "2017-W48"
function isoWeekKey(dateStr) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  const target = new Date(date.valueOf());
  const dayNr = (date.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay()) + 7) % 7);
  }
  const weekNumber = 1 + Math.round((firstThursday - target.valueOf()) / (7 * 24 * 3600 * 1000));
  const isoYear = new Date(firstThursday).getUTCFullYear();
  return `${isoYear}-W${String(weekNumber).padStart(2, '0')}`;
}

// Sums a breakdown map (drillMap/regionMap-shaped) over a set of dates and returns the top key.
function topBreakdownKey(breakdownMap, dates) {
  const totals = {};
  dates.forEach(d => {
    const entry = breakdownMap[d];
    if (!entry) return;
    Object.entries(entry).forEach(([k, v]) => {
      totals[k] = (totals[k] || 0) + v;
    });
  });
  const keys = Object.keys(totals);
  return keys.length ? keys.reduce((a, b) => (totals[a] >= totals[b] ? a : b)) : null;
}

// "2017-11" -> "2016-11"; "2017-W48" -> "2016-W48"
function yoyKey(periodKey, type) {
  if (type === 'month') {
    const [y, m] = periodKey.split('-');
    return `${Number(y) - 1}-${m}`;
  }
  const [y, w] = periodKey.split('-W');
  return `${Number(y) - 1}-W${w}`;
}

// Builds "this month" / "this week" rollups (latest period present in the data vs the one before it,
// plus the same period one year prior, when the fetched range covers it).
function buildPeriodSummary(dataMap, drillMap, regionMap) {
  const dates = Object.keys(dataMap).sort();
  if (dates.length === 0) return { month: null, week: null };

  const monthOf = {};
  const weekOf = {};
  dates.forEach(d => {
    monthOf[d] = d.substring(0, 7);
    weekOf[d] = isoWeekKey(d);
  });

  const monthTotals = {};
  const weekTotals = {};
  dates.forEach(d => {
    monthTotals[monthOf[d]] = (monthTotals[monthOf[d]] || 0) + dataMap[d];
    weekTotals[weekOf[d]] = (weekTotals[weekOf[d]] || 0) + dataMap[d];
  });

  const monthKeys = Object.keys(monthTotals).sort();
  const weekKeys = Object.keys(weekTotals).sort();

  const lastMonth = monthKeys[monthKeys.length - 1];
  const prevMonth = monthKeys.length > 1 ? monthKeys[monthKeys.length - 2] : null;
  const lastWeek = weekKeys[weekKeys.length - 1];
  const prevWeek = weekKeys.length > 1 ? weekKeys[weekKeys.length - 2] : null;

  const monthDates = dates.filter(d => monthOf[d] === lastMonth);
  const weekDates = dates.filter(d => weekOf[d] === lastWeek);

  const monthYoyKey = lastMonth ? yoyKey(lastMonth, 'month') : null;
  const weekYoyKey = lastWeek ? yoyKey(lastWeek, 'week') : null;

  return {
    month: {
      label: lastMonth,
      current: monthTotals[lastMonth],
      prior: prevMonth != null ? monthTotals[prevMonth] : null,
      yoyTotal: monthYoyKey != null && monthTotals[monthYoyKey] != null ? monthTotals[monthYoyKey] : null,
      topCategory: topBreakdownKey(drillMap, monthDates),
      topRegion: topBreakdownKey(regionMap, monthDates),
    },
    week: {
      label: lastWeek,
      current: weekTotals[lastWeek],
      prior: prevWeek != null ? weekTotals[prevWeek] : null,
      yoyTotal: weekYoyKey != null && weekTotals[weekYoyKey] != null ? weekTotals[weekYoyKey] : null,
      topCategory: topBreakdownKey(drillMap, weekDates),
      topRegion: topBreakdownKey(regionMap, weekDates),
    },
  };
}

export default function transformProps(chartProps) {
  const { width, height, formData, queriesData } = chartProps;
  const {
    metricMode = 'sales',
    showAnnotations = true,
    showPeriodSummary = true,
    yearStart = 2014,
    yearEnd = 2017,
  } = formData;

  const rawData = queriesData[0]?.data || [];
  console.log('[EnhancedCalendar] rows:', rawData.length, 'sample:', rawData[0]);

  // dataMap: { "2014-11-24": value }
  const dataMap = {};

  // drillMap: { "2014-11-24": { Furniture: 500, Technology: 300, "Office Supplies": 200 } }
  const drillMap = {};

  // regionMap / subCategoryMap: same shape as drillMap, keyed by region / sub-category
  const regionMap = {};
  const subCategoryMap = {};

  // discountAccum: { "2014-11-24": { sum, count } } -> averaged into avgDiscountMap below
  const discountAccum = {};

  rawData.forEach(row => {
    const dateRaw = row.order_date || row.__timestamp;
    if (!dateRaw) return;

    const dateKey = typeof dateRaw === 'string'
      ? dateRaw.substring(0, 10)
      : new Date(dateRaw).toISOString().substring(0, 10);

    const salesVal  = parseFloat(row['SUM(sales)']  || row.sales  || 0);
    const profitVal = parseFloat(row['SUM(profit)'] || row.profit || 0);
    const val = metricMode === 'profit' ? profitVal : salesVal;
    const category = row.category || 'Unknown';
    const region = row.region || 'Unknown';
    const subCategory = row.sub_category || 'Unknown';
    const discount = parseFloat(row['AVG(discount)']);

    // Aggregate into dataMap
    dataMap[dateKey] = (dataMap[dateKey] || 0) + val;

    // Build drill-down map by category
    if (!drillMap[dateKey]) drillMap[dateKey] = {};
    drillMap[dateKey][category] = (drillMap[dateKey][category] || 0) + val;

    // Build region / sub-category breakdowns
    if (!regionMap[dateKey]) regionMap[dateKey] = {};
    regionMap[dateKey][region] = (regionMap[dateKey][region] || 0) + val;

    if (!subCategoryMap[dateKey]) subCategoryMap[dateKey] = {};
    subCategoryMap[dateKey][subCategory] = (subCategoryMap[dateKey][subCategory] || 0) + val;

    if (!Number.isNaN(discount)) {
      if (!discountAccum[dateKey]) discountAccum[dateKey] = { sum: 0, count: 0 };
      discountAccum[dateKey].sum += discount;
      discountAccum[dateKey].count += 1;
    }
  });

  // avgDiscountMap: { "2014-11-24": 0.18 } -- mean of the per-row-group AVG(discount)
  const avgDiscountMap = {};
  Object.entries(discountAccum).forEach(([dateKey, { sum, count }]) => {
    avgDiscountMap[dateKey] = count ? sum / count : null;
  });

  console.log('[EnhancedCalendar] dataMap keys:', Object.keys(dataMap).length);

  const periodSummary = buildPeriodSummary(dataMap, drillMap, regionMap);

  return {
    width,
    height,
    dataMap,
    drillMap,
    regionMap,
    subCategoryMap,
    avgDiscountMap,
    periodSummary,
    metricMode,
    showAnnotations,
    showPeriodSummary,
    yearStart: parseInt(yearStart, 10),
    yearEnd: parseInt(yearEnd, 10),
  };
}