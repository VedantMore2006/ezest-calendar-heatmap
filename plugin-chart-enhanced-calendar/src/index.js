import { ChartMetadata, ChartPlugin } from '@superset-ui/core';
import transformProps from './transformProps';
import controlPanel from './controlPanel';
import EnhancedCalendar from './EnhancedCalendar';
import buildQuery from './buildQuery';

const metadata = new ChartMetadata({
  name: 'Enhanced Calendar Heatmap',
  description: 'Calendar heatmap with dynamic range, profit/sales toggle, drill-down and AI annotations',
  thumbnail: '',
  tags: ['Calendar', 'Heatmap', 'Time', 'e-Zest'],
});

export default class EnhancedCalendarPlugin extends ChartPlugin {
  constructor() {
    super({
      metadata,
      transformProps,
      controlPanel,
      Chart: EnhancedCalendar,
      buildQuery,
    });
  }
}
