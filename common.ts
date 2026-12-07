import { useApp } from '../lib/store';
import type { Metric, WeeklySeries } from '../lib/types';

export function useSeries(metric: Metric): WeeklySeries | null {
  const { builder, filters } = useApp();
  return builder ? builder(filters, metric) : null;
}

export function useNetworkSeries(metric: Metric): WeeklySeries | null {
  const { builder } = useApp();
  return builder ? builder({ hospital: -1, department: -1, diagnosis: -1, service: -1 }, metric) : null;
}

export const METRIC_OPTIONS = [
  { value: 'opd', label: 'OPD Visits' },
  { value: 'admissions', label: 'Admissions' },
  { value: 'lab', label: 'Lab Tests' },
  { value: 'billing', label: 'Billing' },
];
