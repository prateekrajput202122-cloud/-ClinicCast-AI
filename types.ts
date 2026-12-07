export type Metric = 'opd' | 'admissions' | 'lab' | 'billing';
export type ModelName = 'Seasonal Naive' | 'SARIMA' | 'ETS' | 'Prophet' | 'Machine Learning';
export type Reliability = 'High' | 'Medium' | 'Low';

export interface Hospital {
  id: string;
  name: string;
  short: string;
  color: string;
  weight: number;
}

export interface Holiday {
  name: string;
  date: string;
  demandEffect: number;
  capacityEffect: number;
}

export interface RawData {
  n: number;
  source: string;
  patientHash: Uint32Array;
  hospitalRawCode: Int32Array;
  hospitalRawDict: string[];
  hospital: Int8Array;
  visitDay: Int32Array;
  admissionDay: Int32Array;
  dischargeDay: Int32Array;
  dobDay: Int32Array;
  age: Float32Array;
  gender: Int8Array;
  diagnosisCode: Int32Array;
  diagnosisDict: string[];
  department: Int8Array;
  service: Int8Array;
  labTest: Int8Array;
  billing: Float64Array;
}

export interface CleanData extends RawData {
  flags: Uint32Array;
  diagnosisGroup: Int8Array;
  diagnosisConfidence: Float32Array;
  diagnosisNormalized: Int32Array;
  normalizedDict: string[];
  ageDerived: Uint8Array;
  billingOutlier: Uint8Array;
  usable: Uint8Array;
}

export interface QualityIssue {
  key: string;
  label: string;
  count: number;
  severity: 'info' | 'warn' | 'error';
}

export interface QualityReport {
  total: number;
  valid: number;
  missing: number;
  duplicate: number;
  invalid: number;
  outlierCount: number;
  completeness: number;
  issues: QualityIssue[];
  columns: { field: string; missing: number; pct: number }[];
  surgeWeeks: number[];
  hospitals: { name: string; records: number; valid: number }[];
}

export interface Filters {
  hospital: number;
  department: number;
  diagnosis: number;
  service: number;
}

export interface WeeklySeries {
  weeks: number[];
  values: number[];
  observed: boolean[];
  outlier: boolean[];
  holidays: string[];
  metric: Metric;
  label: string;
  total: number;
}

export interface ModelResult {
  name: ModelName;
  fitted: number[];
  forecast: number[];
  residuals: number[];
  diagnostics: Record<string, number | string>;
  fallback?: string;
  featureImportance?: { name: string; value: number }[];
}

export interface BacktestFold {
  origin: number;
  week: number;
  actual: number;
  forecast: number;
  error: number;
}

export interface BacktestResult {
  segmentKey: string;
  segmentLabel: string;
  metric: Metric;
  modelName: ModelName;
  folds: BacktestFold[];
  mape: number;
  wape: number;
  mae: number;
  rmse: number;
  bias: number;
  stability: number;
  mapeExclusions: number;
  score: number;
  eligible: boolean;
  reason: string;
}

export interface Segment {
  key: string;
  label: string;
  hospital: number;
  department: number;
  service: number;
  diagnosis: number;
  level: 'network' | 'hospital' | 'department' | 'service' | 'leaf' | 'diagnosis';
  metric: Metric;
  series: WeeklySeries;
  volume: number;
}

export interface ForecastRow {
  forecast_week: string;
  hospital_id: string;
  service_type: string;
  department: string;
  diagnosis_group: string;
  metric: Metric;
  forecast_value: number;
  lower_80: number;
  upper_80: number;
  lower_95: number;
  upper_95: number;
  model_name: string;
  scenario_name: string;
  segmentKey: string;
  level: string;
  forecast_reliability: Reliability;
  reliability_reasons: string[];
  history: number[];
  historyWeeks: number[];
  intervalWidth: number;
  observedRatio: number;
}

export interface ModelSelection {
  segmentKey: string;
  segmentLabel: string;
  metric: Metric;
  selected: ModelName;
  wape: number;
  mape: number;
  bias: number;
  naiveWape: number;
  beatsNaive: boolean;
  reliability: Reliability;
  reasons: string[];
  eligible: boolean;
}

export interface ReconciliationRow {
  metric: Metric;
  level: string;
  key: string;
  week: string;
  before: number;
  after: number;
  adjustment: number;
  method: string;
}

export interface ScenarioConfig {
  name: string;
  dengueLevel: 'none' | 'mild' | 'moderate' | 'severe' | 'custom';
  dengueCustomPct: number;
  dengueWeeks: number;
  promotionEnabled: boolean;
  promotionWeeks: number;
  promotionPct: number;
  priceEnabled: boolean;
  pricePct: number;
  elasticity: number;
  holidayEnabled: boolean;
  holidayDemandPct: number;
  holidayCapacityPct: number;
  combined: boolean;
}

export interface ScenarioImpact {
  week: string;
  baselineOpd: number;
  adjustedOpd: number;
  baselineAdmissions: number;
  adjustedAdmissions: number;
  baselineLab: number;
  adjustedLab: number;
  baselineBilling: number;
  adjustedBilling: number;
  additionalBeds: number;
  additionalDoctors: number;
  additionalNurses: number;
  additionalTechnicians: number;
}

export interface SavedScenario {
  id: string;
  name: string;
  config: ScenarioConfig;
  impacts: ScenarioImpact[];
  savedAt: number;
}

export interface PlanningRow {
  week: string;
  opd: number;
  admissions: number;
  requiredBeds: number;
  doctors: number;
  nurses: number;
  labTests: number;
  followUpCalls: number;
  capacityGap: number;
  recommendedAction: string;
  existingBeds: number;
  technicians: number;
  supportStaff: number;
  billing: number;
}

export interface Settings {
  seed: number;
  records: number;
  horizon: number;
  origins: number;
  minObservedWeeks: number;
  avgStay: number;
  occupancy: number;
  existingBeds: number;
  doctorThroughput: number;
  nurseHoursPerAdmission: number;
  nurseHoursWeek: number;
  testsPerTechWeek: number;
  supportThroughput: number;
  followUpPct: number;
  callsPerStaffWeek: number;
  labCapacity: number;
  reconcileMethod: 'Bottom-up' | 'Proportional' | 'MinT-style';
  holidays: Holiday[];
  enabledModels: Record<ModelName, boolean>;
}

export interface Pipeline {
  ranAt: number;
  segments: Segment[];
  backtests: BacktestResult[];
  forecasts: ForecastRow[];
  modelFits: Record<string, ModelResult[]>;
  selections: ModelSelection[];
  reconciliation: ReconciliationRow[];
  planning: PlanningRow[];
  scenarioImpacts: ScenarioImpact[];
  targetStatus: {
    eligibleSegments: number;
    beatNaive: number;
    beatNaivePct: number;
    targetMet: boolean;
    mapeBelow15: number;
    mapeTargetMet: boolean;
    meanBias: number;
    totalFolds: number;
    exclusions: number;
  };
  futureWeeks: number[];
}

export interface UploadState {
  fileName: string;
  headers: string[];
  rows: Record<string, unknown>[];
  mapping: Record<string, string>;
  preview: Record<string, unknown>[];
}
