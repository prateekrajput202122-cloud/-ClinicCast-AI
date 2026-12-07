import { DEPARTMENTS, DIAGNOSIS_GROUPS, HOSPITALS, HOSPITAL_ALIASES, LAB_TESTS, SERVICES } from './constants';
import { classifyDataset } from './diagnosis';
import type { CleanData, QualityReport, RawData } from './types';
import { iqrBounds, mad, median, mondayOf, NA_DAY, parseDay, tick } from './utils';

export const FLAG = {
  MISSING_DIAGNOSIS: 1 << 0,
  MISSING_BILLING: 1 << 1,
  MISSING_DOB: 1 << 2,
  MISSING_AGE: 1 << 3,
  MISSING_DISCHARGE: 1 << 4,
  INVALID_DATE: 1 << 5,
  INVALID_AGE: 1 << 6,
  NEGATIVE_BILLING: 1 << 7,
  INCONSISTENT_HOSPITAL: 1 << 8,
  INCOMPLETE_ADMISSION: 1 << 9,
  DUPLICATE: 1 << 10,
  OUTLIER_BILLING: 1 << 11,
  AGE_DERIVED: 1 << 12,
};

export const FLAG_LABELS: { bit: number; label: string; severity: 'info' | 'warn' | 'error' }[] = [
  { bit: FLAG.MISSING_DIAGNOSIS, label: 'Missing diagnosis', severity: 'warn' },
  { bit: FLAG.MISSING_BILLING, label: 'Missing billing amount', severity: 'warn' },
  { bit: FLAG.MISSING_DOB, label: 'Missing date of birth', severity: 'info' },
  { bit: FLAG.MISSING_AGE, label: 'Missing age', severity: 'info' },
  { bit: FLAG.MISSING_DISCHARGE, label: 'Missing discharge date', severity: 'warn' },
  { bit: FLAG.INVALID_DATE, label: 'Invalid / inconsistent date', severity: 'error' },
  { bit: FLAG.INVALID_AGE, label: 'Invalid age (unresolvable)', severity: 'error' },
  { bit: FLAG.NEGATIVE_BILLING, label: 'Negative billing amount', severity: 'error' },
  { bit: FLAG.INCONSISTENT_HOSPITAL, label: 'Inconsistent hospital name (normalised)', severity: 'info' },
  { bit: FLAG.INCOMPLETE_ADMISSION, label: 'Incomplete admission episode', severity: 'warn' },
  { bit: FLAG.DUPLICATE, label: 'Exact duplicate record', severity: 'error' },
  { bit: FLAG.OUTLIER_BILLING, label: 'Billing outlier (IQR, retained)', severity: 'info' },
  { bit: FLAG.AGE_DERIVED, label: 'Age derived from date of birth', severity: 'info' },
];

const MIN_DAY = parseDay('2000-01-01');
const MAX_DAY = parseDay('2027-12-31');

export function canonicalHospital(raw: string): number {
  const s = (raw || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return -1;
  if (HOSPITAL_ALIASES[s] !== undefined) return HOSPITAL_ALIASES[s];
  for (const [k, v] of Object.entries(HOSPITAL_ALIASES)) {
    if (k.length >= 7 && (s.includes(k) || k.includes(s))) return v;
  }
  for (let i = 0; i < HOSPITALS.length; i++) {
    if (s.includes(HOSPITALS[i].short.toLowerCase())) return i;
  }
  return -1;
}

export function matchDimension(raw: string, options: string[]): number {
  const s = (raw || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return -1;
  const aliases: Record<string, string> = {
    opd: 'OPD', outpatient: 'OPD', 'out patient': 'OPD',
    ipd: 'IPD', inpatient: 'IPD', admission: 'IPD', admitted: 'IPD',
    lab: 'Laboratory', laboratory: 'Laboratory', pathology: 'Laboratory', diagnostics: 'Laboratory',
    emergency: 'Emergency', casualty: 'Emergency', er: 'Emergency',
    'general medicine': 'General Medicine', medicine: 'General Medicine', genmed: 'General Medicine',
    pediatrics: 'Pediatrics', paediatrics: 'Pediatrics', child: 'Pediatrics',
    cardiology: 'Cardiology', cardiac: 'Cardiology',
    orthopedics: 'Orthopedics', orthopaedics: 'Orthopedics', ortho: 'Orthopedics',
  };
  if (aliases[s]) { const i = options.indexOf(aliases[s]); if (i >= 0) return i; }
  for (let i = 0; i < options.length; i++) {
    const o = options[i].toLowerCase();
    if (s === o || s.includes(o) || o.includes(s)) return i;
  }
  return -1;
}

export function matchLab(raw: string): number {
  const s = (raw || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
  if (!s || /^(na|none|nil|not done|--)$/.test(s)) return -1;
  for (let i = 0; i < LAB_TESTS.length; i++) {
    const o = LAB_TESTS[i].toLowerCase();
    if (s === o || s.includes(o) || o.includes(s)) return i;
  }
  return LAB_TESTS.length - 1;
}

export function matchGender(raw: string): number {
  const s = (raw || '').toLowerCase().trim();
  if (/^(f|female|woman)$/.test(s)) return 0;
  if (/^(m|male|man)$/.test(s)) return 1;
  if (/^(o|other|trans)$/.test(s)) return 2;
  return 3;
}

export async function cleanData(raw: RawData, onProgress?: (pct: number, label: string) => void): Promise<{ clean: CleanData; quality: QualityReport; surgeWeeks: number[] }> {
  const n = raw.n;
  const flags = new Uint32Array(n);
  const usable = new Uint8Array(n);
  const ageDerived = new Uint8Array(n);
  const billingOutlier = new Uint8Array(n);
  const diagnosisGroup = new Int8Array(n).fill(-1);
  const diagnosisConfidence = new Float32Array(n);
  const diagnosisNormalized = new Int32Array(n).fill(-1);

  // Work on a shallow copy: the raw arrays are preserved byte-for-byte.
  const clean: CleanData = {
    ...raw,
    hospital: Int8Array.from(raw.hospital),
    visitDay: Int32Array.from(raw.visitDay),
    admissionDay: Int32Array.from(raw.admissionDay),
    dischargeDay: Int32Array.from(raw.dischargeDay),
    dobDay: Int32Array.from(raw.dobDay),
    age: Float32Array.from(raw.age),
    billing: Float64Array.from(raw.billing),
    flags, usable, ageDerived, billingOutlier,
    diagnosisGroup, diagnosisConfidence, diagnosisNormalized, normalizedDict: [],
  };

  const seen = new Set<string>();
  const counts = new Map<number, number>();
  const bump = (bit: number) => counts.set(bit, (counts.get(bit) ?? 0) + 1);

  for (let i = 0; i < n; i++) {
    let f = 0;
    const vd = clean.visitDay[i];
    const validVisit = vd !== NA_DAY && vd >= MIN_DAY && vd <= MAX_DAY;

    // Hospital name harmonisation (never deletes a record).
    const rawName = clean.hospitalRawDict[clean.hospitalRawCode[i]] ?? '';
    const canonical = canonicalHospital(rawName);
    if (canonical >= 0) clean.hospital[i] = canonical;
    else if (clean.hospital[i] < 0 || clean.hospital[i] > 3) clean.hospital[i] = -1;
    if (rawName && rawName.toLowerCase().replace(/[^a-z0-9]/g, '') !== HOSPITALS[Math.max(0, canonical)].name.toLowerCase().replace(/[^a-z0-9]/g, '')) {
      f |= FLAG.INCONSISTENT_HOSPITAL;
    }

    // Age derivation from date of birth where possible.
    let a = clean.age[i];
    const dob = clean.dobDay[i];
    if (dob === NA_DAY || dob < MIN_DAY || dob > MAX_DAY) f |= FLAG.MISSING_DOB;
    if (!Number.isFinite(a) || a < 0) f |= FLAG.MISSING_AGE;
    if ((!Number.isFinite(a) || a < 0 || a > 120) && validVisit && dob !== NA_DAY && dob >= MIN_DAY && dob < vd) {
      a = (vd - dob) / 365.25;
      clean.age[i] = a;
      ageDerived[i] = 1;
      f |= FLAG.AGE_DERIVED;
    }
    if (!Number.isFinite(a) || a < 0 || a > 120) f |= FLAG.INVALID_AGE;

    // Dates: invalid, out-of-range or logically inconsistent.
    const adm = clean.admissionDay[i], dis = clean.dischargeDay[i];
    if (!validVisit) f |= FLAG.INVALID_DATE;
    if (adm !== NA_DAY && (adm < MIN_DAY || adm > MAX_DAY || (validVisit && adm < vd - 2))) f |= FLAG.INVALID_DATE;
    if (dis !== NA_DAY && (dis < MIN_DAY || dis > MAX_DAY || (adm !== NA_DAY && dis < adm))) f |= FLAG.INVALID_DATE;
    if (dob !== NA_DAY && validVisit && dob > vd) f |= FLAG.INVALID_DATE;
    if (adm !== NA_DAY && dis === NA_DAY) { f |= FLAG.MISSING_DISCHARGE; f |= FLAG.INCOMPLETE_ADMISSION; }

    // Billing: negative values are flagged and masked (never invented).
    let b = clean.billing[i];
    if (Number.isNaN(b)) f |= FLAG.MISSING_BILLING;
    else if (b < 0) { f |= FLAG.NEGATIVE_BILLING; b = NaN; clean.billing[i] = NaN; }
    if (clean.diagnosisCode[i] < 0) f |= FLAG.MISSING_DIAGNOSIS;

    // Exact duplicate detection on a composite business key.
    const key = `${clean.patientHash[i]}|${vd}|${clean.hospital[i]}|${clean.service[i]}|${clean.department[i]}|${Math.round(Number.isFinite(b) ? b : -1)}|${clean.diagnosisCode[i]}`;
    if (seen.has(key)) f |= FLAG.DUPLICATE;
    else seen.add(key);

    flags[i] = f;
    usable[i] = (f & FLAG.DUPLICATE) === 0 && validVisit && clean.hospital[i] >= 0 ? 1 : 0;

    for (const { bit } of FLAG_LABELS) if (f & bit) bump(bit);
    if (i % 100000 === 0 && i > 0) { onProgress?.(Math.round((i / n) * 70), `Cleaning ${i.toLocaleString('en-IN')} records`); await tick(); }
  }

  onProgress?.(76, 'Classifying free-text diagnoses');
  classifyDataset(clean);
  await tick();

  // Robust IQR outlier detection per service. Outliers are retained.
  onProgress?.(84, 'Detecting billing outliers');
  const byService: number[][] = SERVICES.map(() => []);
  for (let i = 0; i < n; i++) {
    const b = clean.billing[i];
    if (Number.isFinite(b) && b >= 0 && clean.service[i] >= 0) byService[clean.service[i]].push(b);
  }
  const bounds = byService.map(vals => iqrBounds(vals.length > 100000 ? vals.filter((_, k) => k % 3 === 0) : vals));
  let outlierCount = 0;
  for (let i = 0; i < n; i++) {
    const b = clean.billing[i], sv = clean.service[i];
    if (Number.isFinite(b) && sv >= 0 && (b < bounds[sv].lo || b > bounds[sv].hi)) {
      billingOutlier[i] = 1; flags[i] |= FLAG.OUTLIER_BILLING; bump(FLAG.OUTLIER_BILLING); outlierCount++;
    }
  }

  // Genuine dengue surges are detected and preserved (never smoothed away).
  const startWeek = mondayOf(parseDay('2023-01-02'));
  const dengueWeekly = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (!usable[i] || clean.diagnosisGroup[i] !== 0 || clean.visitDay[i] === NA_DAY) continue;
    const w = mondayOf(clean.visitDay[i]);
    dengueWeekly.set(w, (dengueWeekly.get(w) ?? 0) + 1);
  }
  const dValues = [...dengueWeekly.values()];
  const dMed = median(dValues), dMad = mad(dValues);
  const threshold = dMed + 3 * 1.4826 * Math.max(1, dMad);
  const surgeWeeks = [...dengueWeekly.entries()].filter(([, v]) => v > threshold).map(([w]) => w).sort((a, b) => a - b);

  let valid = 0, missing = 0, duplicate = 0, invalid = 0;
  const MISSING_MASK = FLAG.MISSING_DIAGNOSIS | FLAG.MISSING_BILLING | FLAG.MISSING_DOB | FLAG.MISSING_AGE | FLAG.MISSING_DISCHARGE;
  const INVALID_MASK = FLAG.INVALID_DATE | FLAG.INVALID_AGE | FLAG.NEGATIVE_BILLING | FLAG.INCOMPLETE_ADMISSION;
  for (let i = 0; i < n; i++) {
    const f = flags[i];
    if (f & MISSING_MASK) missing++;
    if (f & FLAG.DUPLICATE) duplicate++;
    if (f & INVALID_MASK) invalid++;
    if (usable[i] && !(f & INVALID_MASK)) valid++;
  }

  const colDefs: { field: string; missing: number }[] = [
    { field: 'Patient_ID', missing: 0 },
    { field: 'Hospital_ID', missing: 0 },
    { field: 'Visit_Date', missing: 0 },
    { field: 'Admission_Date', missing: 0 },
    { field: 'Discharge_Date', missing: 0 },
    { field: 'Date_of_Birth', missing: 0 },
    { field: 'Age', missing: 0 },
    { field: 'Gender', missing: 0 },
    { field: 'Diagnosis', missing: 0 },
    { field: 'Department', missing: 0 },
    { field: 'Service_Type', missing: 0 },
    { field: 'Lab_Test_Type', missing: 0 },
    { field: 'Billing_Amount', missing: 0 },
  ];
  for (let i = 0; i < n; i++) {
    colDefs[0].missing += clean.patientHash[i] === 0 ? 1 : 0;
    colDefs[1].missing += clean.hospital[i] < 0 ? 1 : 0;
    colDefs[2].missing += clean.visitDay[i] === NA_DAY ? 1 : 0;
    colDefs[3].missing += clean.admissionDay[i] === NA_DAY ? 1 : 0;
    colDefs[4].missing += clean.dischargeDay[i] === NA_DAY ? 1 : 0;
    colDefs[5].missing += clean.dobDay[i] === NA_DAY ? 1 : 0;
    colDefs[6].missing += !Number.isFinite(clean.age[i]) || clean.age[i] < 0 ? 1 : 0;
    colDefs[7].missing += clean.gender[i] === 3 ? 1 : 0;
    colDefs[8].missing += clean.diagnosisCode[i] < 0 ? 1 : 0;
    colDefs[9].missing += clean.department[i] < 0 ? 1 : 0;
    colDefs[10].missing += clean.service[i] < 0 ? 1 : 0;
    colDefs[11].missing += clean.labTest[i] < 0 ? 1 : 0;
    colDefs[12].missing += Number.isNaN(clean.billing[i]) ? 1 : 0;
  }

  const hospitalRows = HOSPITALS.map((h, idx) => {
    let records = 0, ok = 0;
    for (let i = 0; i < n; i++) if (clean.hospital[i] === idx) { records++; if (usable[i] && !(flags[i] & INVALID_MASK)) ok++; }
    return { name: h.short, records, valid: ok };
  });

  const quality: QualityReport = {
    total: n, valid, missing, duplicate, invalid, outlierCount,
    completeness: n ? (valid / n) * 100 : 0,
    issues: FLAG_LABELS.map(x => ({ key: String(x.bit), label: x.label, count: counts.get(x.bit) ?? 0, severity: x.severity })),
    columns: colDefs.map(c => ({ field: c.field, missing: c.missing, pct: n ? (c.missing / n) * 100 : 0 })),
    surgeWeeks, hospitals: hospitalRows,
  };
  onProgress?.(100, 'Data quality report ready');
  return { clean, quality, surgeWeeks };
}

export function diagnosisGroupName(i: number): string { return DIAGNOSIS_GROUPS[i]?.name ?? 'Unknown'; }
export function departmentName(i: number): string { return i < 0 ? 'All Departments' : DEPARTMENTS[i] ?? 'Unknown'; }
export function serviceName(i: number): string { return i < 0 ? 'All Services' : SERVICES[i] ?? 'Unknown'; }
