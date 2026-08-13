import React, { useState, useEffect, useMemo, useRef } from 'react';
import { computePatterns, computeDayInsights, ordinal } from './insights';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS   = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const CATEGORY_COLORS = {
  'Furniture': '#4e79a7',
  'Technology': '#f28e2b',
  'Office Supplies': '#59a14f',
  'Unknown': '#bab0ac',
};

// Sequential warm heat scale (pale yellow -> orange -> deep red) for sales intensity.
const HEAT_STOPS = [
  [255, 255, 204],
  [253, 141, 60],
  [189, 0, 38],
];

function heatColor(intensity) {
  const t = Math.min(Math.max(intensity, 0), 1);
  const segment = t < 0.5 ? 0 : 1;
  const localT = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
  const [r1, g1, b1] = HEAT_STOPS[segment];
  const [r2, g2, b2] = HEAT_STOPS[segment + 1];
  const r = Math.round(r1 + (r2 - r1) * localT);
  const g = Math.round(g1 + (g2 - g1) * localT);
  const b = Math.round(b1 + (b2 - b1) * localT);
  return `rgb(${r},${g},${b})`;
}

function getColor(value, mode, min, max) {
  if (value === undefined || value === null) return '#eee';
  if (mode === 'profit') {
    if (value < 0) {
      const intensity = Math.min(Math.abs(value) / (Math.abs(min) || 1), 1);
      return `rgb(255,${Math.round(255*(1-intensity*0.85))},${Math.round(255*(1-intensity*0.85))})`;
    }
    const intensity = Math.min(value / (max || 1), 1);
    return `rgb(${Math.round(255*(1-intensity*0.85))},${Math.round(180+75*intensity)},${Math.round(255*(1-intensity*0.85))})`;
  }
  const intensity = max > 0 ? Math.min(value / max, 1) : 0;
  return heatColor(intensity);
}

function buildYearGrid(year, dataMap) {
  const jan1    = new Date(year, 0, 1);
  const startDow = (jan1.getDay() + 6) % 7;
  const start   = new Date(jan1);
  start.setDate(start.getDate() - startDow);

  const weeks = [];
  const current = new Date(start);

  while (true) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const dateStr = current.toISOString().substring(0, 10);
      week.push({
        date: new Date(current),
        dateStr,
        value: dataMap[dateStr],
        inYear: current.getFullYear() === year,
      });
      current.setDate(current.getDate() + 1);
    }
    weeks.push(week);
    if (current.getFullYear() > year && current.getMonth() > 0) break;
  }
  return weeks;
}

function DrillDownPanel({ date, drillData, metricMode, onClose }) {
  if (!drillData) return (
    <div style={panelStyle}>
      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8 }}>
        <strong>{date}</strong>
        <span style={{ cursor:'pointer', color:'#999' }} onClick={onClose}>✕</span>
      </div>
      <div style={{ color:'#999', fontSize:12 }}>No data for this day.</div>
    </div>
  );

  const entries = Object.entries(drillData).sort((a,b) => b[1]-a[1]);
  const total   = entries.reduce((s,[,v]) => s+v, 0);
  const maxVal  = entries[0]?.[1] || 1;
  const label   = metricMode === 'profit' ? 'Profit' : 'Sales';

  return (
    <div style={panelStyle}>
      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:10 }}>
        <strong style={{ fontSize:13 }}>{date}</strong>
        <span style={{ cursor:'pointer', color:'#aaa', fontSize:16 }} onClick={onClose}>✕</span>
      </div>
      <div style={{ fontSize:12, color:'#555', marginBottom:10 }}>
        Total {label}: <strong style={{ color: total < 0 ? '#c33':'#333' }}>
          ${total.toFixed(2)}
        </strong>
      </div>
      {entries.map(([cat, val]) => (
        <div key={cat} style={{ marginBottom:8 }}>
          <div style={{ display:'flex', justifyContent:'space-between', fontSize:11, marginBottom:2 }}>
            <span style={{ color: CATEGORY_COLORS[cat] || '#666' }}>■ {cat}</span>
            <span style={{ color: val < 0 ? '#c33':'#333' }}>${val.toFixed(2)}</span>
          </div>
          <div style={{ background:'#f0f0f0', borderRadius:3, height:8 }}>
            <div style={{
              width: `${Math.abs(val)/Math.abs(maxVal)*100}%`,
              height:8,
              borderRadius:3,
              background: val < 0 ? '#e55' : (CATEGORY_COLORS[cat] || '#4e79a7'),
              transition: 'width 0.3s ease',
            }}/>
          </div>
        </div>
      ))}
    </div>
  );
}

const sectionLabelStyle = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: '#8a8f98',
  marginBottom: 8,
};

const dayInsightLineStyle = {
  fontSize: 11,
  color: '#333',
  marginBottom: 5,
  background: '#f4f8fd',
  borderLeft: '3px solid #4a90d9',
  padding: '5px 10px',
  borderRadius: 3,
};

const panelStyle = {
  padding: '12px 16px',
  background: '#fff',
  borderRadius: 8,
  border: '1px solid #e0e0e0',
  boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
  maxWidth: '100%',
  boxSizing: 'border-box',
};

export default function EnhancedCalendar({
  dataMap, drillMap, regionMap, subCategoryMap, avgDiscountMap, periodSummary,
  metricMode, showAnnotations, showPeriodSummary,
  yearStart, yearEnd, width, height,
}) {
  const [tooltip, setTooltip]       = useState(null);
  const [drillDay, setDrillDay]     = useState(null);
  const [annotations, setAnnotations]   = useState({});
  const [aiDrill, setAiDrill]           = useState(null);
  const [periodAI, setPeriodAI]         = useState({});
  const svgRef = useRef(null);

  const allValues = Object.values(dataMap).filter(v => v != null);
  const min = Math.min(...allValues, 0);
  const max = Math.max(...allValues, 1);

  const patterns = useMemo(() => computePatterns(dataMap), [dataMap]);
  const dayInsights = useMemo(
    () => (drillDay ? computeDayInsights(dataMap, drillMap, drillDay) : null),
    [drillDay, dataMap, drillMap],
  );

  // Top 5 anomaly days -- visual ▲▼ markers only, computed client-side, no AI call.
  useEffect(() => {
    if (!showAnnotations) { setAnnotations({}); return; }
    const sorted = Object.entries(dataMap)
      .sort((a,b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 5);
    const ann = {};
    sorted.forEach(([date, val]) => { ann[date] = val >= 0 ? '▲' : '▼'; });
    setAnnotations(ann);
  }, [dataMap, showAnnotations]);

  // Fetch AI insight for the currently selected day
  useEffect(() => {
    if (!drillDay || !dataMap[drillDay]) { setAiDrill(null); return; }
    let cancelled = false;
    setAiDrill({ date: drillDay, loading: true, annotation: null });
    fetch('/ai/annotate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: drillDay,
        value: dataMap[drillDay],
        metric_mode: metricMode,
        category_breakdown: drillMap?.[drillDay] || {},
        region_breakdown: regionMap?.[drillDay] || {},
        sub_category_breakdown: subCategoryMap?.[drillDay] || {},
        avg_discount: avgDiscountMap?.[drillDay] ?? null,
        all_values: Object.values(dataMap),
      }),
    })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then(data => {
      if (!cancelled) setAiDrill({ date: drillDay, loading: false, annotation: data.annotation || null });
    })
    .catch(() => {
      if (!cancelled) setAiDrill({ date: drillDay, loading: false, annotation: null });
    });
    return () => { cancelled = true; };
  }, [drillDay, dataMap, metricMode]);

  // Fetch AI trend narratives for the latest week/month present in the data
  useEffect(() => {
    if (!showPeriodSummary || (!periodSummary?.month && !periodSummary?.week)) {
      setPeriodAI({});
      return;
    }

    const jobs = [];
    if (periodSummary.month) jobs.push(['month', periodSummary.month]);
    if (periodSummary.week) jobs.push(['week', periodSummary.week]);

    setPeriodAI(() => {
      const next = {};
      jobs.forEach(([type]) => { next[type] = { loading: true, annotation: null }; });
      return next;
    });

    jobs.forEach(([type, period]) => {
      fetch('/ai/annotate-period', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          period_type: type,
          period_label: period.label,
          current_total: period.current,
          prior_total: period.prior,
          prior_year_total: period.yoyTotal,
          metric_mode: metricMode,
          top_category: period.topCategory,
          top_region: period.topRegion,
        }),
      })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(data => setPeriodAI(prev => ({ ...prev, [type]: { loading: false, annotation: data.annotation || null } })))
      .catch(() => setPeriodAI(prev => ({ ...prev, [type]: { loading: false, annotation: null } })));
    });
  }, [showPeriodSummary, periodSummary, metricMode]);

  // Export PNG
  const exportPNG = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const data = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([data], { type: 'image/svg+xml' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'calendar-heatmap.svg'; a.click();
    URL.revokeObjectURL(url);
  };

  const years    = [];
  for (let y = yearStart; y <= yearEnd; y++) years.push(y);

  const cellSize = 13;
  const cellGap  = 2;
  const step     = cellSize + cellGap;
  const label    = metricMode === 'profit' ? 'Profit' : 'Sales';

  // Superset passes the chart panel's real pixel width via a ResizeObserver on every
  // resize/zoom -- use it to decide row (side-by-side) vs. stacked layout, instead of
  // a fixed sidebar width that breaks under browser zoom or a narrow panel.
  const isNarrow = typeof width === 'number' && width < 700;

  return (
    <div style={{ fontFamily:'sans-serif', padding:'12px' }}>

      {/* Header row */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
        <div style={{ fontSize:13, fontWeight:600, color:'#333' }}>
          {label} Calendar Heatmap
          <span style={{ fontSize:11, color:'#999', fontWeight:400, marginLeft:8 }}>
            {yearStart}–{yearEnd}
          </span>
        </div>
        <div style={{ display:'flex', alignItems:'center' }}>
          <button onClick={exportPNG} style={{
            fontSize:11, padding:'3px 10px', borderRadius:4,
            border:'1px solid #ddd', background:'#fafafa',
            cursor:'pointer', color:'#555',
          }}>
            ⬇ Export SVG
          </button>
        </div>
      </div>

      <div style={{ display:'flex', flexDirection: isNarrow ? 'column' : 'row', gap:20, alignItems:'flex-start' }}>

      {/* Left: insights sidebar (reading order first -- text before the picture) */}
      <div style={{
        flex: isNarrow ? '1 1 auto' : '0 0 clamp(260px, 28%, 340px)',
        width: isNarrow ? '100%' : undefined,
        maxWidth: isNarrow ? 'none' : 340,
        maxHeight: isNarrow ? 'none' : 700,
        overflowY: isNarrow ? 'visible' : 'auto',
        boxSizing: 'border-box',
      }}>

      {/* Period trend summary */}
      {showPeriodSummary && (periodAI.month || periodAI.week) && (
        <div style={{ marginBottom:14 }}>
          {periodAI.month && (
            <div style={{ fontSize:11, color:'#333', background:'#eef4fb', border:'1px solid #d7e6f5', borderRadius:6, padding:'6px 10px', marginBottom:8 }}>
              <strong>This month ({periodSummary?.month?.label}):</strong>{' '}
              {periodAI.month.loading ? 'Summarizing…' : (periodAI.month.annotation || 'No summary available.')}
            </div>
          )}
          {periodAI.week && (
            <div style={{ fontSize:11, color:'#333', background:'#eef4fb', border:'1px solid #d7e6f5', borderRadius:6, padding:'6px 10px' }}>
              <strong>This week ({periodSummary?.week?.label}):</strong>{' '}
              {periodAI.week.loading ? 'Summarizing…' : (periodAI.week.annotation || 'No summary available.')}
            </div>
          )}
        </div>
      )}

      {/* Drill-down panel */}
      {drillDay && (
        <DrillDownPanel
          date={drillDay}
          drillData={drillMap?.[drillDay]}
          metricMode={metricMode}
          onClose={() => setDrillDay(null)}
        />
      )}

      {/* AI Insights panel */}
      <div style={{ marginTop: 18 }}>
        <div style={sectionLabelStyle}>AI Insights</div>
        {(patterns.currentStreak || patterns.longestStreak || (patterns.bestWeekday && patterns.worstWeekday)) && (
          <div style={{ marginBottom: 14 }}>
            <div style={sectionLabelStyle}>Patterns</div>
            {patterns.currentStreak && (
              <div style={{ fontSize:11, color:'#333', marginBottom:5, background:'#f0f7f0', borderLeft:'3px solid #59a14f', padding:'5px 10px', borderRadius:3 }}>
                Currently on a {patterns.currentStreak.length}-day {patterns.currentStreak.type === 'growth' ? 'growth' : 'decline'} streak
                {' '}(through {patterns.currentStreak.endDate}).
              </div>
            )}
            {patterns.longestStreak && (
              <div style={{ fontSize:11, color:'#333', marginBottom:5, background:'#f0f7f0', borderLeft:'3px solid #59a14f', padding:'5px 10px', borderRadius:3 }}>
                Longest streak: {patterns.longestStreak.length} consecutive {patterns.longestStreak.type === 'growth' ? 'rising' : 'falling'} days
                {' '}({patterns.longestStreak.startDate} → {patterns.longestStreak.endDate}).
              </div>
            )}
            {patterns.bestWeekday && patterns.worstWeekday && patterns.bestWeekday.day !== patterns.worstWeekday.day && (
              <div style={{ fontSize:11, color:'#333', marginBottom:5, background:'#f0f7f0', borderLeft:'3px solid #59a14f', padding:'5px 10px', borderRadius:3 }}>
                Strongest weekday: {patterns.bestWeekday.day} (avg ${patterns.bestWeekday.avg.toFixed(0)}). Weakest: {patterns.worstWeekday.day} (avg ${patterns.worstWeekday.avg.toFixed(0)}).
              </div>
            )}
          </div>
        )}
        {drillDay ? (
          <div>
            <div style={sectionLabelStyle}>Selected day: {drillDay}</div>
            {dayInsights ? (
              <>
                <div style={dayInsightLineStyle}>
                  {ordinal(dayInsights.weekdayRank)} highest {dayInsights.weekday} out of {dayInsights.weekdayTotal} {dayInsights.weekday}s on record.
                </div>
                <div style={dayInsightLineStyle}>
                  {dayInsights.zScore >= 0 ? '+' : ''}{dayInsights.zScore.toFixed(1)}σ vs the daily mean
                  {' '}(mean ${dayInsights.mean.toFixed(0)}, median ${dayInsights.median.toFixed(0)}).
                </div>
                {dayInsights.momentum && (
                  <div style={dayInsightLineStyle}>
                    {dayInsights.momentum.ratio != null ? `${dayInsights.momentum.ratio.toFixed(1)}×` : 'N/A'} the trailing {dayInsights.momentum.days}-day average
                    {' '}(${dayInsights.momentum.trailingAvg.toFixed(0)}).
                  </div>
                )}
                {dayInsights.concentration && (
                  <div style={dayInsightLineStyle}>
                    {(dayInsights.concentration.share * 100).toFixed(0)}% of revenue from {dayInsights.concentration.topCategory}
                    {dayInsights.concentration.datasetAvgShare != null
                      ? ` (typical top-category share: ${(dayInsights.concentration.datasetAvgShare * 100).toFixed(0)}%).`
                      : '.'}
                  </div>
                )}
                {aiDrill?.annotation && (
                  <div style={{ ...dayInsightLineStyle, background:'#fff7e6', borderLeft:'3px solid #f5a623' }}>
                    {aiDrill.annotation}
                  </div>
                )}
                {aiDrill?.loading && (
                  <div style={{ fontSize:11, color:'#aaa' }}>Fetching AI summary...</div>
                )}
              </>
            ) : (
              <div style={{ fontSize:11, color:'#999' }}>No data for this day.</div>
            )}
          </div>
        ) : (
          <div style={{ fontSize:11, color:'#999' }}>Click a day on the calendar to see its insights.</div>
        )}
      </div>

      </div>
      {/* end sidebar */}

      {/* Right: calendar */}
      <div style={{ flex:'1 1 0%', minWidth:0, overflowX:'auto' }}>

      {/* Legend */}
      <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:14, fontSize:11, color:'#777' }}>
        {metricMode === 'profit'
          ? <><span style={{color:'#e55'}}>■ Loss</span><span style={{marginLeft:8,color:'#2a2'}}>■ Gain</span></>
          : <><span>Low</span>
            {[0.15,0.35,0.55,0.75,0.95].map(t => (
              <span key={t} style={{
                width:13, height:13, borderRadius:2, display:'inline-block',
                background: getColor(max*t, 'sales', min, max),
              }}/>
            ))}
            <span>High</span>
          </>
        }
        {showAnnotations && (
          <span style={{ marginLeft:16, color:'#888' }}>▲▼ = peak/low days</span>
        )}
      </div>

      {/* Year grids */}
      {years.map(year => {
        const weeks = buildYearGrid(year, dataMap);
        const svgW  = weeks.length * step + 36;
        const svgH  = 7 * step + 26;

        return (
          <div key={year} style={{ marginBottom:20 }}>
            <div style={{ fontWeight:700, fontSize:12, color:'#444', marginBottom:3 }}>{year}</div>
            <div style={{ display:'flex' }}>

              {/* Day labels */}
              <div style={{ display:'flex', flexDirection:'column', marginRight:4, paddingTop:16 }}>
                {DAYS.map((d,i) => (
                  <div key={d} style={{ height:step, fontSize:9, color:'#aaa', lineHeight:`${step}px` }}>
                    {i%2===0 ? d : ''}
                  </div>
                ))}
              </div>

              <svg ref={year===yearStart ? svgRef : null} width={svgW} height={svgH}>
                {/* Month labels */}
                {weeks.map((week, wi) => {
                  const first = week.find(d => d.inYear);
                  if (!first || wi === 0) return null;
                  const isStart = first.date.getDate() <= 7;
                  if (!isStart) return null;
                  return (
                    <text key={wi} x={wi*step} y={10} fontSize={9} fill="#888">
                      {MONTHS[first.date.getMonth()]}
                    </text>
                  );
                })}

                {/* Cells */}
                {weeks.map((week, wi) =>
                  week.map(day => {
                    if (!day.inYear) return null;
                    const x   = wi * step;
                    const y   = ((day.date.getDay()+6)%7) * step + 14;
                    const ann = annotations[day.dateStr];
                    const isSelected = drillDay === day.dateStr;

                    return (
                      <g key={day.dateStr}>
                        <rect
                          x={x} y={y}
                          width={cellSize} height={cellSize}
                          rx={2}
                          fill={getColor(day.value, metricMode, min, max)}
                          stroke={isSelected ? '#333' : ann ? '#666' : 'none'}
                          strokeWidth={isSelected ? 2 : ann ? 1.5 : 0}
                          style={{ cursor:'pointer', transition:'opacity 0.1s' }}
                          opacity={drillDay && !isSelected ? 0.6 : 1}
                          onMouseEnter={e => setTooltip({
                            x: e.clientX, y: e.clientY,
                            date: day.dateStr, value: day.value, ann,
                          })}
                          onMouseLeave={() => setTooltip(null)}
                          onClick={() => setDrillDay(
                            isSelected ? null : day.dateStr
                          )}
                        />
                        {ann && (
                          <text
                            x={x+cellSize/2} y={y+cellSize-2}
                            fontSize={7} fill="#333"
                            textAnchor="middle"
                            style={{ pointerEvents:'none' }}
                          >
                            {ann}
                          </text>
                        )}
                      </g>
                    );
                  })
                )}
              </svg>
            </div>
          </div>
        );
      })}

      {/* Hover tooltip */}
      {tooltip && (
        <div style={{
          position:'fixed', left:tooltip.x+14, top:tooltip.y-14,
          background:'#fff', border:'1px solid #ddd', borderRadius:6,
          padding:'7px 11px', fontSize:12,
          boxShadow:'0 2px 10px rgba(0,0,0,0.12)',
          pointerEvents:'none', zIndex:9999,
        }}>
          <div style={{ fontWeight:600, marginBottom:2 }}>{tooltip.date}</div>
          <div style={{ color: tooltip.value < 0 ? '#c33':'#2a2' }}>
            {label}: ${tooltip.value != null ? tooltip.value.toFixed(2) : 'No data'}
          </div>
          {tooltip.ann && (
            <div style={{ color:'#888', fontSize:10, marginTop:2 }}>
              {tooltip.value >= 0 ? 'Peak day' : 'Low day'} (top 5)
            </div>
          )}
          <div style={{ color:'#bbb', fontSize:10, marginTop:2 }}>Click to drill down</div>
        </div>
      )}

      </div>
      {/* end calendar column */}

      </div>
      {/* end flex row */}

    </div>
  );
}
