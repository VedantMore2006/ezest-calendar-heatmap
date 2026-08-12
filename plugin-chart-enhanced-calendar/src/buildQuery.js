import { buildQueryContext } from '@superset-ui/core';

export default function buildQuery(formData) {
  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns: ['order_date', 'category'],
      metrics: [
        { expressionType: 'SIMPLE', column: { column_name: 'sales' }, aggregate: 'SUM', label: 'SUM(sales)' },
        { expressionType: 'SIMPLE', column: { column_name: 'profit' }, aggregate: 'SUM', label: 'SUM(profit)' },
      ],
      orderby: [['order_date', true]],
      row_limit: 50000,
    },
  ]);
}