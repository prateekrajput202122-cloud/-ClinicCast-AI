import type { Holiday, Hospital, Metric, ModelName } from './types';

export const HOSPITALS: Hospital[] = [
  { id: 'PCH-01', name: 'Pune Central Community Hospital', short: 'Pune Central', color: '#1d4ed8', weight: 0.32 },
  { id: 'PEH-02', name: 'Pune East Community Hospital', short: 'Pune East', color: '#0d9488', weight: 0.24 },
  { id: 'PWH-03', name: 'Pune West Community Hospital', short: 'Pune West', color: '#7c3aed', weight: 0.25 },
  { id: 'PNH-04', name: 'Pune North Community Hospital', short: 'Pune North', color: '#e07a3f', weight: 0.19 },
];

export const HOSPITAL_ALIASES: Record<string, number> = {
  'pune central': 0, 'pune central community hospital': 0, 'pch': 0, 'pch01': 0,
  'pune central hosp': 0, 'central pune': 0, 'pune central community hosp': 0,
  'pune east': 1, 'pune east community hospital': 1, 'peh': 1, 'peh02': 1,
  'east pune': 1, 'pune east hosp': 1,
  'pune west': 2, 'pune west community hospital': 2, 'pwh': 2, 'pwh03': 2,
  'west pune': 2, 'pune west hosp': 2,
  'pune north': 3, 'pune north community hospital': 3, 'pnh': 3, 'pnh04': 3,
  'north pune': 3, 'pune north hosp': 3,
};

export const DEPARTMENTS = [
  'General Medicine', 'Pediatrics', 'Emergency', 'Cardiology', 'Orthopedics', 'Pathology',
];
export const SERVICES = ['OPD', 'Laboratory', 'IPD', 'Emergency'];
export const LAB_TESTS = [
  'CBC', 'Dengue NS1', 'Malaria Smear', 'HbA1c', 'Lipid Panel', 'LFT', 'KFT',
  'Urine Routine', 'Widal', 'Blood Culture',
];
export const GENDERS = ['Female', 'Male', 'Other', 'Unknown'];

export interface DiagnosisGroupDef {
  name: string;
  color: string;
  keywords: string[];
}

export const DIAGNOSIS_GROUPS: DiagnosisGroupDef[] = [
  { name: 'Dengue', color: '#dc2626', keywords: ['dengue', 'ns1', 'dengue fever', 'dengue hemorrhagic', 'dhf', 'dengue shock', 'platelet', 'viral fever dengue'] },
  { name: 'Fever', color: '#f59e0b', keywords: ['fever', 'pyrexia', 'febrile', 'viral fever', 'typhoid', 'malaria', 'high grade fever', 'fever of unknown origin'] },
  { name: 'Respiratory Infections', color: '#0ea5e9', keywords: ['respiratory', 'cough', 'cold', 'urti', 'lrti', 'pneumonia', 'bronchitis', 'asthma', 'copd', 'sore throat', 'influenza', 'breathlessness', 'chest infection'] },
  { name: 'Gastrointestinal Disorders', color: '#10b981', keywords: ['gastro', 'gastroenteritis', 'diarrhoea', 'diarrhea', 'vomiting', 'abdominal pain', 'gastritis', 'acid reflux', 'dysentery', 'loose motions', 'nausea'] },
  { name: 'Diabetes', color: '#8b5cf6', keywords: ['diabetes', 'diabetic', 'dm', 'hba1c', 'hyperglycemia', 'blood sugar', 'type 2 diabetes', 'insulin'] },
  { name: 'Hypertension', color: '#6366f1', keywords: ['hypertension', 'htn', 'high blood pressure', 'bp high', 'hypertensive', 'blood pressure'] },
  { name: 'Other', color: '#94a3b8', keywords: ['injury', 'fracture', 'routine checkup', 'follow up', 'anemia', 'headache', 'back pain', 'dermatitis', 'urinary tract infection', 'cardiac', 'orthopedic', 'general weakness', 'observation'] },
  { name: 'Unknown', color: '#cbd5e1', keywords: [] },
];

export const DIAGNOSIS_VARIANTS: Record<string, string[]> = {
  Dengue: ['Dengue Fever', 'dengue  ns1 positive', '? Dengue', 'Dengue haemorrhagic fever', 'DG fever', 's/o dengue', 'Dengue with thrombocytopenia', 'dengu fever'],
  Fever: ['Fever', 'viral fever', 'FVR since 3 days', 'pyrexia', 'febrile illness', 'high grade fever', 'fever? typhoid', 'PUO'],
  'Respiratory Infections': ['URTI', 'upper respiratory tract infection', 'cough & cold', 'pneumonia', 'acute bronchitis', 'breathlessness / asthma', 'sore throat', 'LRTI', 'influenza like illness'],
  'Gastrointestinal Disorders': ['Acute gastroenteritis', 'GE with vomiting', 'diarrhoea', 'loose motions', 'abdominal pain', 'gastritis', 'dysentery', 'nausea/vomiting'],
  Diabetes: ['Type 2 Diabetes Mellitus', 'DM follow up', 'diabetic', 'High HbA1c', 'hyperglycemia', 'diabetes mellitus'],
  Hypertension: ['Hypertension', 'HTN', 'high BP', 'essential hypertension', 'hypertensive follow up'],
  Other: ['Routine checkup', 'Fracture R tibia', 'Anemia', 'Headache', 'Low back ache', 'UTI', 'Cardiac evaluation', 'General weakness', 'Post-op follow up'],
  Unknown: ['', 'not recorded', 'NA', 'unspecified', '--'],
};

export const METRICS: { key: Metric; label: string; color: string; unit: string }[] = [
  { key: 'opd', label: 'OPD Visits', color: '#1d4ed8', unit: 'visits' },
  { key: 'admissions', label: 'Admissions', color: '#0d9488', unit: 'admissions' },
  { key: 'lab', label: 'Lab Tests', color: '#7c3aed', unit: 'tests' },
  { key: 'billing', label: 'Billing', color: '#e07a3f', unit: 'INR' },
];

export const MODEL_NAMES: ModelName[] = ['Seasonal Naive', 'SARIMA', 'ETS', 'Prophet', 'Machine Learning'];

export const MODEL_DESCRIPTIONS: Record<ModelName, string> = {
  'Seasonal Naive': 'Previous-year weekly demand using a 52-week lag. Falls back to a trailing mean when less than 52 weeks of history exist.',
  'SARIMA': 'Seasonal autoregressive integrated model. Seasonal differencing at lag 52 plus AR/seasonal-AR terms fitted by ridge-regularised least squares with AIC order selection and Ljung-Box residual diagnostics. Browser build uses an OLS approximation; the Python pipeline fits statsmodels SARIMAX.',
  'ETS': 'Additive Holt-Winters exponential smoothing with grid-searched level, trend, damping and seasonal smoothing parameters (52-week seasonality where history allows).',
  'Prophet': 'Piecewise-linear trend with changepoints, Fourier yearly seasonality and configurable Indian holiday regressors fitted by ridge regression. Browser build is a Prophet-style Fourier regression; the Python pipeline uses the Prophet library.',
  'Machine Learning': 'Gradient-boosted regression trees on leakage-safe lag features (1,2,4,8,13,26,52), rolling statistics, calendar, holiday, hospital and service features. Random Forest fallback for short series. Python pipeline uses LightGBM/XGBoost with RandomForestRegressor fallback.',
};

export const DEFAULT_HOLIDAYS: Holiday[] = [
  { name: 'Republic Day', date: '2023-01-26', demandEffect: -0.18, capacityEffect: -0.25 },
  { name: 'Holi', date: '2023-03-08', demandEffect: -0.12, capacityEffect: -0.15 },
  { name: 'Ganesh Chaturthi', date: '2023-09-19', demandEffect: -0.08, capacityEffect: -0.10 },
  { name: 'Dussehra', date: '2023-10-24', demandEffect: -0.10, capacityEffect: -0.12 },
  { name: 'Diwali', date: '2023-11-12', demandEffect: -0.22, capacityEffect: -0.28 },
  { name: 'Independence Day', date: '2023-08-15', demandEffect: -0.15, capacityEffect: -0.20 },
  { name: 'Republic Day', date: '2024-01-26', demandEffect: -0.18, capacityEffect: -0.25 },
  { name: 'Holi', date: '2024-03-25', demandEffect: -0.12, capacityEffect: -0.15 },
  { name: 'Ganesh Chaturthi', date: '2024-09-07', demandEffect: -0.08, capacityEffect: -0.10 },
  { name: 'Dussehra', date: '2024-10-12', demandEffect: -0.10, capacityEffect: -0.12 },
  { name: 'Diwali', date: '2024-10-31', demandEffect: -0.22, capacityEffect: -0.28 },
  { name: 'Independence Day', date: '2024-08-15', demandEffect: -0.15, capacityEffect: -0.20 },
  { name: 'Republic Day', date: '2025-01-26', demandEffect: -0.18, capacityEffect: -0.25 },
  { name: 'Holi', date: '2025-03-14', demandEffect: -0.12, capacityEffect: -0.15 },
  { name: 'Ganesh Chaturthi', date: '2025-08-27', demandEffect: -0.08, capacityEffect: -0.10 },
  { name: 'Dussehra', date: '2025-10-02', demandEffect: -0.10, capacityEffect: -0.12 },
  { name: 'Diwali', date: '2025-10-20', demandEffect: -0.22, capacityEffect: -0.28 },
  { name: 'Independence Day', date: '2025-08-15', demandEffect: -0.15, capacityEffect: -0.20 },
  { name: 'Republic Day', date: '2026-01-26', demandEffect: -0.18, capacityEffect: -0.25 },
  { name: 'Holi', date: '2026-03-04', demandEffect: -0.12, capacityEffect: -0.15 },
  { name: 'Ganesh Chaturthi', date: '2026-09-14', demandEffect: -0.08, capacityEffect: -0.10 },
  { name: 'Dussehra', date: '2026-10-20', demandEffect: -0.10, capacityEffect: -0.12 },
  { name: 'Diwali', date: '2026-11-08', demandEffect: -0.22, capacityEffect: -0.28 },
  { name: 'Independence Day', date: '2026-08-15', demandEffect: -0.15, capacityEffect: -0.20 },
  { name: 'Republic Day', date: '2027-01-26', demandEffect: -0.18, capacityEffect: -0.25 },
];

export const EXPECTED_FIELDS = [
  'Patient_ID', 'Hospital_ID', 'Visit_Date', 'Admission_Date', 'Discharge_Date',
  'Date_of_Birth', 'Age', 'Gender', 'Diagnosis', 'Department', 'Service_Type',
  'Lab_Test_Type', 'Billing_Amount',
];

export const COLUMN_SYNONYMS: Record<string, string[]> = {
  Patient_ID: ['patientid', 'patient', 'patientno', 'pid', 'mrn', 'uhid', 'patientnumber'],
  Hospital_ID: ['hospitalid', 'hospital', 'hospitalname', 'facility', 'site', 'center', 'centre'],
  Visit_Date: ['visitdate', 'dateofvisit', 'opddate', 'encounterdate', 'date', 'visit'],
  Admission_Date: ['admissiondate', 'admitdate', 'ipddate', 'admittedon'],
  Discharge_Date: ['dischargedate', 'discharge', 'releasedate'],
  Date_of_Birth: ['dateofbirth', 'dob', 'birthdate', 'birthday'],
  Age: ['age', 'ageyears', 'patientage'],
  Gender: ['gender', 'sex', 'patientgender'],
  Diagnosis: ['diagnosis', 'diagnosistext', 'clinicaldiagnosis', 'dx', 'condition', 'complaint'],
  Department: ['department', 'dept', 'specialty', 'unit', 'ward'],
  Service_Type: ['servicetype', 'service', 'encountertype', 'visittype', 'caretype'],
  Lab_Test_Type: ['labtesttype', 'labtest', 'testtype', 'investigation', 'testname'],
  Billing_Amount: ['billingamount', 'billing', 'billamount', 'amount', 'charges', 'cost', 'revenue'],
};
