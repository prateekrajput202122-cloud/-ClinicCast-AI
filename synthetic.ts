import { DEFAULT_HOLIDAYS, DEPARTMENTS, DIAGNOSIS_VARIANTS, GENDERS, HOSPITALS, LAB_TESTS, SERVICES } from './constants';
import type { Holiday, RawData } from './types';
import { gaussian, hash32, mondayOf, mulberry32, NA_DAY, parseDay, parseNumber, tick, weightedChoice } from './utils';

const START_MONDAY = parseDay('2023-01-02');
const END_SUNDAY = parseDay('2026-11-29');
export const HISTORY_WEEKS = Math.round((END_SUNDAY - START_MONDAY + 1) / 7);

function makeDict() {
  const dict: string[] = [];
  const map = new Map<string, number>();
  return {
    dict,
    id(v: string): number {
      let i = map.get(v);
      if (i === undefined) { i = dict.length; dict.push(v); map.set(v, i); }
      return i;
    },
  };
}

const HOSPITAL_RAW_VARIANTS: Record<number, string[]> = {
  0: ['Pune Central Community Hospital', 'PCH', 'Pune Central Hosp', 'pune central'],
  1: ['Pune East Community Hospital', 'PEH', 'Pune East Hosp', 'East Pune'],
  2: ['Pune West Community Hospital', 'PWH', 'Pune West Hosp', 'West Pune'],
  3: ['Pune North Community Hospital', 'PNH', 'Pune North Hosp', 'North Pune'],
};

const DIAG_VARIANTS: { text: string; group: number }[] = [];
Object.entries(DIAGNOSIS_VARIANTS).forEach(([group, variants]) => {
  const gi = ['Dengue', 'Fever', 'Respiratory Infections', 'Gastrointestinal Disorders', 'Diabetes', 'Hypertension', 'Other', 'Unknown'].indexOf(group);
  variants.forEach(v => DIAG_VARIANTS.push({ text: v, group: gi }));
});

function holidayWeekEffects(holidays: Holiday[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const h of holidays) {
    const w = mondayOf(parseDay(h.date));
    m.set(w, (m.get(w) ?? 1) * (1 + h.demandEffect));
  }
  return m;
}

export interface GenerateConfig { seed: number; records: number; holidays: Holiday[]; }

export async function generateSynthetic(
  cfg: GenerateConfig,
  onProgress?: (pct: number, label: string) => void,
): Promise<RawData> {
  const rnd = mulberry32(cfg.seed);
  const n = Math.max(1000, Math.min(500000, Math.floor(cfg.records)));
  const holidayEffects = holidayWeekEffects(cfg.holidays ?? DEFAULT_HOLIDAYS);

  // Deterministic weekly demand shape: trend, annual seasonality, monsoon dengue
  // surges, festival effects and mild noise. Genuine surges are part of the data.
  const weights = new Float64Array(HISTORY_WEEKS);
  let wSum = 0;
  for (let w = 0; w < HISTORY_WEEKS; w++) {
    const monday = START_MONDAY + w * 7;
    const month = new Date(monday * 86400000).getUTCMonth() + 1;
    const year = new Date(monday * 86400000).getUTCFullYear();
    const trend = 1 + 0.00115 * w;
    const annual = 1 + 0.105 * Math.sin((2 * Math.PI * w) / 52 - 0.7) + 0.042 * Math.cos((4 * Math.PI * w) / 52);
    const monsoon = month >= 7 && month <= 10 ? 1 + 0.20 * (0.65 + 0.35 * Math.sin(w / 2.7)) : 1;
    const surgeYear = [0.30, 0.52, 0.38, 0.61][Math.max(0, Math.min(3, year - 2023))] ?? 0.4;
    const surge = (month === 8 || month === 9) && (w % 52 >= 30 && w % 52 <= 40)
      ? 1 + surgeYear * (0.55 + 0.45 * Math.sin((w % 52) / 2.1)) : 1;
    const festival = holidayEffects.get(monday) ?? 1;
    const noise = 0.975 + 0.05 * rnd();
    weights[w] = Math.max(0.15, trend * annual * monsoon * surge * festival * noise);
    wSum += weights[w];
  }

  const dupRate = 0.012;
  const baseN = Math.floor(n / (1 + dupRate));
  const counts = new Int32Array(HISTORY_WEEKS);
  let allocated = 0;
  for (let w = 0; w < HISTORY_WEEKS; w++) {
    counts[w] = Math.max(1, Math.round((weights[w] / wSum) * baseN));
    allocated += counts[w];
  }
  let diff = baseN - allocated;
  for (let w = HISTORY_WEEKS - 1; diff !== 0 && w >= 0; w--) {
    const step = diff > 0 ? 1 : -1;
    if (counts[w] + step > 0) { counts[w] += step; diff -= step; }
  }

  const patientHash = new Uint32Array(n);
  const hospitalRawCode = new Int32Array(n);
  const hospital = new Int8Array(n);
  const visitDay = new Int32Array(n);
  const admissionDay = new Int32Array(n).fill(NA_DAY);
  const dischargeDay = new Int32Array(n).fill(NA_DAY);
  const dobDay = new Int32Array(n);
  const age = new Float32Array(n);
  const gender = new Int8Array(n);
  const diagnosisCode = new Int32Array(n);
  const department = new Int8Array(n);
  const service = new Int8Array(n);
  const labTest = new Int8Array(n).fill(-1);
  const billing = new Float64Array(n);

  const hDict = makeDict();
  const dDict = makeDict();
  const hospitalWeights = HOSPITALS.map(h => h.weight);
  const serviceWeights = [0.52, 0.26, 0.14, 0.08];
  const deptWeights = [0.30, 0.17, 0.16, 0.13, 0.12, 0.12];
  const billingBase = [780, 1250, 18500, 3900];
  const hospitalBillFactor = [1.12, 0.94, 1.03, 0.88];
  const weekdayWeights = [0.18, 0.17, 0.16, 0.15, 0.14, 0.12, 0.08];

  let pos = 0;
  for (let w = 0; w < HISTORY_WEEKS; w++) {
    const monday = START_MONDAY + w * 7;
    const month = new Date(monday * 86400000).getUTCMonth() + 1;
    const surgeIntensity = (month === 8 || month === 9) && (w % 52 >= 30 && w % 52 <= 40) ? 0.24 : (month >= 7 && month <= 10 ? 0.10 : 0.025);
    const dgWeights = [
      0.035 + surgeIntensity, 0.16 + surgeIntensity * 0.35, 0.15, 0.115, 0.105, 0.095, 0.29, 0.05,
    ];
    for (let j = 0; j < counts[w] && pos < n; j++, pos++) {
      const i = pos;
      patientHash[i] = hash32(i ^ cfg.seed) >>> 0;
      const h = weightedChoice(hospitalWeights, rnd);
      hospital[i] = h;
      const rawName = rnd() < 0.032
        ? HOSPITAL_RAW_VARIANTS[h][1 + Math.floor(rnd() * (HOSPITAL_RAW_VARIANTS[h].length - 1))]
        : HOSPITAL_RAW_VARIANTS[h][0];
      hospitalRawCode[i] = hDict.id(rawName);

      const sv = weightedChoice(serviceWeights, rnd);
      service[i] = sv;
      department[i] = sv === 1 ? 5 : sv === 3 ? 2 : weightedChoice(deptWeights, rnd);

      const dg = weightedChoice(dgWeights, rnd);
      const pool = DIAG_VARIANTS.filter(v => v.group === dg);
      const variant = pool[Math.floor(rnd() * pool.length)];
      diagnosisCode[i] = rnd() < 0.025 || !variant || variant.text === '' ? -1 : dDict.id(variant.text);

      const wd = weightedChoice(weekdayWeights, rnd);
      const vd = monday + wd;
      visitDay[i] = rnd() < 0.005 ? NA_DAY : vd;

      let a = Math.min(96, Math.floor(-Math.log(1 - rnd()) * 34));
      if (rnd() < 0.18) a = Math.floor(rnd() * 15);
      if (rnd() < 0.007) a = rnd() < 0.5 ? -4 : 148;
      age[i] = rnd() < 0.012 ? -1 : a;
      dobDay[i] = rnd() < 0.012 ? NA_DAY : Math.round(vd - (a * 365.25 + rnd() * 364));
      gender[i] = weightedChoice([0.47, 0.50, 0.012, 0.018], rnd);

      if (sv === 1 || rnd() < 0.34) labTest[i] = weightedChoice([0.20, 0.13, 0.08, 0.11, 0.09, 0.08, 0.07, 0.10, 0.07, 0.07], rnd);

      const infl = 1 + 0.00072 * w;
      let b = billingBase[sv] * hospitalBillFactor[h] * infl * Math.exp(0.22 * gaussian(rnd)) * (0.82 + 0.36 * rnd());
      if (rnd() < 0.004) b = -Math.abs(b) * 0.35;
      billing[i] = rnd() < 0.015 ? NaN : Math.round(b * 100) / 100;

      if (sv === 2 || (sv === 3 && rnd() < 0.22)) {
        const adm = vd + Math.floor(rnd() * 2);
        admissionDay[i] = adm;
        dischargeDay[i] = rnd() < 0.082 ? NA_DAY : adm + 2 + Math.floor(rnd() * 8);
      }
    }
    if (w % 18 === 0) {
      onProgress?.(Math.round((w / HISTORY_WEEKS) * 82), `Generating week ${w + 1} of ${HISTORY_WEEKS}`);
      await tick();
    }
  }

  // Exact duplicates are injected, not removed. Cleaning flags them.
  while (pos < n) {
    const src = Math.floor(rnd() * Math.max(1, pos));
    const i = pos++;
    patientHash[i] = patientHash[src];
    hospitalRawCode[i] = hospitalRawCode[src];
    hospital[i] = hospital[src];
    visitDay[i] = visitDay[src];
    admissionDay[i] = admissionDay[src];
    dischargeDay[i] = dischargeDay[src];
    dobDay[i] = dobDay[src];
    age[i] = age[src];
    gender[i] = gender[src];
    diagnosisCode[i] = diagnosisCode[src];
    department[i] = department[src];
    service[i] = service[src];
    labTest[i] = labTest[src];
    billing[i] = billing[src];
  }
  onProgress?.(92, 'Finalising columnar dataset');
  await tick();

  return {
    n, source: `Synthetic Pune network (seed ${cfg.seed})`,
    patientHash, hospitalRawCode, hospitalRawDict: hDict.dict, hospital,
    visitDay, admissionDay, dischargeDay, dobDay, age, gender,
    diagnosisCode, diagnosisDict: dDict.dict, department, service, labTest, billing,
  };
}

export function syntheticTemplateInfo() {
  return {
    start: '2023-01-02', end: '2026-11-29', weeks: HISTORY_WEEKS,
    hospitals: HOSPITALS.map(h => h.name), departments: DEPARTMENTS, services: SERVICES,
    labTests: LAB_TESTS, genders: GENDERS,
  };
}

export function parseOptionalNumber(v: unknown): number { return parseNumber(v); }
