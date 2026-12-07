import { DIAGNOSIS_GROUPS } from './constants';
import type { CleanData } from './types';

export const ABBREVIATIONS: Record<string, string> = {
  dg: 'dengue', dng: 'dengue', 's/o': 'suspected', 'h/o': 'history of',
  fvr: 'fever', pyrex: 'pyrexia', urti: 'upper respiratory tract infection',
  lrti: 'lower respiratory tract infection', ge: 'gastroenteritis',
  dm: 'diabetes mellitus', 't2dm': 'type 2 diabetes mellitus', htn: 'hypertension',
  bp: 'blood pressure', puo: 'fever of unknown origin', uti: 'urinary tract infection',
  ns1: 'dengue ns1', hba1c: 'hba1c', copd: 'copd', 'r/o': 'rule out',
  'w/': 'with', 'c/o': 'complaints of', 'h/o dm': 'history of diabetes mellitus',
};

const VOCAB = new Set<string>();
for (const g of DIAGNOSIS_GROUPS) for (const k of g.keywords) for (const t of k.split(/\s+/)) VOCAB.add(t);
for (const extra of ['fever', 'patient', 'suspected', 'acute', 'chronic', 'mild', 'severe', 'positive', 'negative', 'follow', 'up', 'pain', 'infection', 'route', 'checkup', 'routine', 'post', 'operative', 'evaluation']) VOCAB.add(extra);

function levenshtein(a: string, b: string, max = 1): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

export function normalizeDiagnosis(raw: string): string {
  let s = (raw || '').toLowerCase().replace(/[_]+/g, ' ').replace(/[^a-z0-9/+?&().\-\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  for (const [ab, full] of Object.entries(ABBREVIATIONS)) {
    const re = new RegExp(`(^|\\b)${ab.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\b|$)`, 'g');
    s = s.replace(re, `$1${full}$2`);
  }
  const tokens = s.split(/\s+/).filter(Boolean);
  const fixed = tokens.map(t => {
    if (t.length < 5 || VOCAB.has(t)) return t;
    const candidates: string[] = [];
    for (const v of VOCAB) {
      if (v[0] === t[0] && levenshtein(t, v, 1) <= 1) { candidates.push(v); if (candidates.length > 1) break; }
    }
    return candidates.length === 1 ? candidates[0] : t;
  });
  return fixed.join(' ').replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): string[] {
  const t = text.split(/\s+/).filter(x => x.length > 1);
  const out = [...t];
  for (let i = 0; i < t.length - 1; i++) out.push(`${t[i]}_${t[i + 1]}`);
  return out;
}

const DOCS = DIAGNOSIS_GROUPS.map(g => tokenize(g.keywords.join(' ')));
const VOCAB_ALL = new Set<string>();
DOCS.forEach(d => d.forEach(t => VOCAB_ALL.add(t)));
const IDF = new Map<string, number>();
for (const term of VOCAB_ALL) {
  let df = 0;
  for (const d of DOCS) if (d.includes(term)) df++;
  IDF.set(term, Math.log((DOCS.length + 1) / (df + 1)) + 1);
}
function vector(text: string): Map<string, number> {
  const toks = tokenize(text);
  const tf = new Map<string, number>();
  for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
  const v = new Map<string, number>();
  for (const [t, c] of tf) v.set(t, (1 + Math.log(c)) * (IDF.get(t) ?? Math.log(DOCS.length + 1) + 1));
  return v;
}
const DOC_VECTORS = DOCS.map(d => vector(d.join(' ')));
function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) { na += v * v; if (b.has(k)) dot += v * (b.get(k) as number); }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface DiagnosisClassification {
  group: number;
  confidence: number;
  normalized: string;
  scores: number[];
}

export function classifyDiagnosis(raw: string): DiagnosisClassification {
  const normalized = normalizeDiagnosis(raw);
  const scores = new Array<number>(DIAGNOSIS_GROUPS.length).fill(0);
  if (!normalized || /^(na|n\/a|not recorded|unspecified|unknown|--|nil)$/.test(normalized)) {
    return { group: 7, confidence: 0.08, normalized, scores: [0, 0, 0, 0, 0, 0, 0, 1] };
  }
  const v = vector(normalized);
  for (let i = 0; i < DIAGNOSIS_GROUPS.length; i++) {
    scores[i] = cosine(v, DOC_VECTORS[i]);
    let boost = 0;
    for (const kw of DIAGNOSIS_GROUPS[i].keywords) {
      if (normalized.includes(kw)) boost += 0.10 + 0.02 * kw.split(' ').length;
    }
    scores[i] += boost;
  }
  // 'Unknown' never wins when any signal exists.
  scores[7] = 0;
  const sorted = [...scores].sort((a, b) => b - a);
  const top = sorted[0], second = sorted[1];
  let best = scores.indexOf(top);
  if (top < 0.075) {
    best = 7;
    return { group: best, confidence: 0.12, normalized, scores };
  }
  if (best === 6 && top < 0.16) best = 7;
  const margin = (top - second) / Math.max(top, 1e-9);
  const confidence = Math.max(0.15, Math.min(0.99, 0.45 + 0.5 * margin + 0.2 * Math.min(1, top)));
  return { group: best, confidence, normalized, scores };
}

export function classifyDataset(clean: CleanData): void {
  const cache = new Map<number, DiagnosisClassification>();
  const normMap = new Map<string, number>();
  const normDict: string[] = [];
  for (let i = 0; i < clean.n; i++) {
    const code = clean.diagnosisCode[i];
    if (code < 0) {
      clean.diagnosisGroup[i] = 7;
      clean.diagnosisConfidence[i] = 0;
      clean.diagnosisNormalized[i] = -1;
      continue;
    }
    let c = cache.get(code);
    if (!c) { c = classifyDiagnosis(clean.diagnosisDict[code] ?? ''); cache.set(code, c); }
    clean.diagnosisGroup[i] = c.group;
    clean.diagnosisConfidence[i] = c.confidence;
    let ni = normMap.get(c.normalized);
    if (ni === undefined) { ni = normDict.length; normDict.push(c.normalized); normMap.set(c.normalized, ni); }
    clean.diagnosisNormalized[i] = ni;
  }
  clean.normalizedDict = normDict;
}
