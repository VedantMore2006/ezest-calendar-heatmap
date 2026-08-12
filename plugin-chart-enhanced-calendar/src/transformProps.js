export default function transformProps(chartProps) {
  const { width, height, formData, queriesData } = chartProps;
  const {
    metricMode = 'sales',
    showAnnotations = true,
    yearStart = 2014,
    yearEnd = 2017,
  } = formData;

  const rawData = queriesData[0]?.data || [];
  console.log('[EnhancedCalendar] rows:', rawData.length, 'sample:', rawData[0]);

  // dataMap: { "2014-11-24": value }
  const dataMap = {};

  // drillMap: { "2014-11-24": { Furniture: 500, Technology: 300, "Office Supplies": 200 } }
  const drillMap = {};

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

    // Aggregate into dataMap
    dataMap[dateKey] = (dataMap[dateKey] || 0) + val;

    // Build drill-down map by category
    if (!drillMap[dateKey]) drillMap[dateKey] = {};
    drillMap[dateKey][category] = (drillMap[dateKey][category] || 0) + val;
  });

  console.log('[EnhancedCalendar] dataMap keys:', Object.keys(dataMap).length);

  return {
    width,
    height,
    dataMap,
    drillMap,
    metricMode,
    showAnnotations,
    yearStart: parseInt(yearStart, 10),
    yearEnd: parseInt(yearEnd, 10),
  };
}