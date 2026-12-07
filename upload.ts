import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { COLUMN_SYNONYMS, EXPECTED_FIELDS, GENDERS } from './constants';
import { canonicalHospital, matchDimension, matchGender, matchLab } from './cleaning';
import type { RawData } from './types';
import { hash32, NA_DAY, parseDay, parseNumber, tick } from './utils';
import { DEPARTMENTS, SERVICES } from './constants';

export interface ParsedUpload {
  fileName: string;
  headers: string[];
  rows: Record<string, unknown>[];
  mapping: Record<string, string>;
}

function normHeader(h: string): string { return h.toLowerCase().replace(/[^a-z0-9]/g, ''); }

export function detectMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {};
  for (const field of EXPECTED_FIELDS) {
    const target = normHeader(field);
    let found = headers.find(h => normHeader(h) === target);
    if (!found) {
      const syn = COLUMN_SYNONYMS[field] ?? [];
      found = headers.find(h => syn.some(s => normHeader(h) === s || normHeader(h).includes(s)));
    }
    mapping[field] = found ?? '';
  }
  return mapping;
}

export async function parseUploadFile(file: File): Promise<ParsedUpload> {
  const lower = file.name.toLowerCase();
  let rows: Record<string, unknown>[] = [];
  if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.tsv')) {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true, skipEmptyLines: 'greedy', dynamicTyping: false,
      delimiter: lower.endsWith('.tsv') ? '\t' : '',
    });
    rows = (parsed.data ?? []).filter(r => r && Object.keys(r).length > 0);
  } else {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  }
  const headers = rows.length ? Object.keys(rows[0]) : [];
  return { fileName: file.name, headers, rows, mapping: detectMapping(headers) };
}

function makeDict() {
  const dict: string[] = [];
  const map = new Map<string, number>();
  return { dict, id(v: string) { let i = map.get(v); if (i === undefined) { i = dict.length; dict.push(v); map.set(v, i); } return i; } };
}

export async function buildRawFromRows(
  parsed: ParsedUpload,
  onProgress?: (pct: number, label: string) => void,
): Promise<RawData> {
  const rows = parsed.rows;
  const n = rows.length;
  const m = parsed.mapping;
  const get = (r: Record<string, unknown>, field: string): unknown => (m[field] ? r[m[field]] : '');
  const patientHash = new Uint32Array(n);
  const hospitalRawCode = new Int32Array(n);
  const hospital = new Int8Array(n);
  const visitDay = new Int32Array(n);
  const admissionDay = new Int32Array(n).fill(NA_DAY);
  const dischargeDay = new Int32Array(n).fill(NA_DAY);
  const dobDay = new Int32Array(n);
  const age = new Float32Array(n);
  const gender = new Int8Array(n);
  const diagnosisCode = new Int32Array(n).fill(-1);
  const department = new Int8Array(n);
  const service = new Int8Array(n);
  const labTest = new Int8Array(n).fill(-1);
  const billing = new Float64Array(n);
  const hd = makeDict(), dd = makeDict();

  for (let i = 0; i < n; i++) {
    const r = rows[i];
    const pid = String(get(r, 'Patient_ID') ?? '');
    patientHash[i] = hash32(pid.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) ^ i);
    const hraw = String(get(r, 'Hospital_ID') ?? '').trim();
    hospitalRawCode[i] = hd.id(hraw);
    hospital[i] = canonicalHospital(hraw);
    visitDay[i] = parseDay(get(r, 'Visit_Date'));
    const adm = parseDay(get(r, 'Admission_Date'));
    if (adm !== NA_DAY) admissionDay[i] = adm;
    const dis = parseDay(get(r, 'Discharge_Date'));
    if (dis !== NA_DAY) dischargeDay[i] = dis;
    dobDay[i] = parseDay(get(r, 'Date_of_Birth'));
    const a = parseNumber(get(r, 'Age'));
    age[i] = Number.isFinite(a) ? a : -1;
    gender[i] = matchGender(String(get(r, 'Gender') ?? ''));
    const dx = String(get(r, 'Diagnosis') ?? '').trim();
    diagnosisCode[i] = dx ? dd.id(dx) : -1;
    department[i] = matchDimension(String(get(r, 'Department') ?? ''), DEPARTMENTS);
    service[i] = matchDimension(String(get(r, 'Service_Type') ?? ''), SERVICES);
    labTest[i] = matchLab(String(get(r, 'Lab_Test_Type') ?? ''));
    const b = parseNumber(get(r, 'Billing_Amount'));
    billing[i] = Number.isFinite(b) ? b : NaN;
    if (i % 25000 === 0 && i > 0) { onProgress?.(Math.round((i / n) * 95), `Mapping ${i.toLocaleString('en-IN')} rows`); await tick(); }
  }
  onProgress?.(100, 'Upload mapped');
  return {
    n, source: `Uploaded: ${parsed.fileName}`, patientHash, hospitalRawCode, hospitalRawDict: hd.dict, hospital,
    visitDay, admissionDay, dischargeDay, dobDay, age, gender, diagnosisCode, diagnosisDict: dd.dict,
    department, service, labTest, billing,
  };
}

export function templateCSV(): string {
  const header = EXPECTED_FIELDS.join(',');
  const rows = [
    ['PT-000001', 'Pune Central Community Hospital', '2026-01-05', '', '', '1985-04-12', '41', 'Female', 'Dengue Fever', 'General Medicine', 'OPD', 'CBC', '980.50'],
    ['PT-000002', 'Pune East Community Hospital', '2026-01-06', '2026-01-06', '2026-01-10', '1971-09-30', '54', 'Male', 'HTN follow up', 'Cardiology', 'IPD', '', '21400.00'],
    ['PT-000003', 'Pune West Community Hospital', '2026-01-07', '', '', '1990-02-18', '36', 'Female', 'Acute gastroenteritis', 'Pathology', 'Laboratory', 'Widal', '1350.00'],
  ];
  return [header, ...rows.map(r => r.join(','))].join('\n') + '\n';
}

export const GENDER_OPTIONS = GENDERS;
