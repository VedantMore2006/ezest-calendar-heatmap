// Idempotently registers @superset-ui/plugin-chart-enhanced-calendar as a workspace
// dependency in a Superset frontend checkout's package.json.
const fs = require('fs');

const pkgPath = process.argv[2];
if (!pkgPath) {
  console.error('Usage: node patch-package-json.js <path-to-package.json>');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const depName = '@superset-ui/plugin-chart-enhanced-calendar';
const depValue = 'file:./plugins/plugin-chart-enhanced-calendar';

pkg.dependencies = pkg.dependencies || {};
if (pkg.dependencies[depName] === depValue) {
  console.log('package.json already registers the plugin -- nothing to do.');
  process.exit(0);
}

pkg.dependencies[depName] = depValue;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(`Added "${depName}": "${depValue}" to dependencies.`);
