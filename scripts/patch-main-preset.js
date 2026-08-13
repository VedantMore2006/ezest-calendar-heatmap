// Idempotently registers EnhancedCalendarPlugin in a Superset frontend checkout's
// src/visualizations/presets/MainPreset.js, next to the stock CalendarChartPlugin.
const fs = require('fs');

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node patch-main-preset.js <path-to-MainPreset.js>');
  process.exit(1);
}

let content = fs.readFileSync(filePath, 'utf8');

if (content.includes('EnhancedCalendarPlugin')) {
  console.log('MainPreset.js already registers EnhancedCalendarPlugin -- nothing to do.');
  process.exit(0);
}

const importAnchor = "import CalendarChartPlugin from '@superset-ui/legacy-plugin-chart-calendar';";
const importLine = "\nimport EnhancedCalendarPlugin from '@superset-ui/plugin-chart-enhanced-calendar';";

if (!content.includes(importAnchor)) {
  console.error(`Could not find the expected import anchor line in ${filePath}:\n  ${importAnchor}\nThe Superset source may have changed shape since this script was written -- register the plugin manually (see plugin-chart-enhanced-calendar/README.md).`);
  process.exit(1);
}
content = content.replace(importAnchor, importAnchor + importLine);

const configureAnchor = 'new CalendarChartPlugin().configure({ key: VizType.Calendar }),';
const configureLine =
  "\n        new EnhancedCalendarPlugin().configure({\n" +
  "          key: 'enhanced_calendar',\n" +
  '        }),';

if (!content.includes(configureAnchor)) {
  console.error(`Could not find the expected configure() anchor line in ${filePath}:\n  ${configureAnchor}\nThe Superset source may have changed shape since this script was written -- register the plugin manually (see plugin-chart-enhanced-calendar/README.md).`);
  process.exit(1);
}
content = content.replace(configureAnchor, configureAnchor + configureLine);

fs.writeFileSync(filePath, content);
console.log('Registered EnhancedCalendarPlugin in MainPreset.js.');
