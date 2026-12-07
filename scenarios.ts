import type { ForecastRow, Holiday, Metric, ScenarioConfig, ScenarioImpact, Settings } from './types';
import { parseDay, mondayOf, NA_DAY } from './utils';

export const DEFAULT_SCENARIO: ScenarioConfig = {
  name: 'Baseline',
  dengueLevel: 'none', dengueCustomPct: 25, dengueWeeks: 6,
  promotionEnabled: false, promotionWeeks: 4, promotionPct: 8,
  priceEnabled: false, pricePct: 5, elasticity: -0.4,
  holidayEnabled: false, holidayDemandPct: -10, holidayCapacityPct: -15,
  combined: true,
};

export const DENGUE_LEVELS: Record<string, number> = { none: 0, mild: 15, moderate: 35, severe: 65 };

export function scenarioAssumptions(cfg: ScenarioConfig): string[] {
  const a: string[] = [
    'Scenario multipliers are planning assumptions applied to model forecasts, not causal estimates.',
    'No clinical or epidemiological validation is claimed.',
  ];
  const pct = cfg.dengueLevel === 'custom' ? cfg.dengueCustomPct : DENGUE_LEVELS[cfg.dengueLevel];
  if (pct > 0) a.push(`Dengue surge: +${pct}% OPD pressure for the first ${cfg.dengueWeeks} weeks; admissions scale at 85%, laboratory tests at 110% and billing at 50% of the OPD uplift.`);
  if (cfg.promotionEnabled) a.push(`Promotion: +${cfg.promotionPct}% OPD for ${cfg.promotionWeeks} weeks; billing scales at 70% of the OPD uplift.`);
  if (cfg.priceEnabled) a.push(`Price change ${cfg.pricePct > 0 ? '+' : ''}${cfg.pricePct}% with demand elasticity ${cfg.elasticity}: billing = baseline x (1 + price%) x (1 + elasticity x price%).`);
  if (cfg.holidayEnabled) a.push(`Holiday weeks: demand ${cfg.holidayDemandPct > 0 ? '+' : ''}${cfg.holidayDemandPct}%; capacity ${cfg.holidayCapacityPct > 0 ? '+' : ''}${cfg.holidayCapacityPct}% (capacity affects staffing gaps, not demand).`);
  if (!cfg.combined) a.push('Combined mode is off: only the first active scenario family is applied.');
  return a;
}

function holidayWeeksInForecast(weeks: string[], holidays: Holiday[]): Set<string> {
  const set = new Set<string>();
  for (const h of holidays) {
    const d = parseDay(h.date);
    if (d === NA_DAY) continue;
    const w = mondayOf(d);
    for (const s of weeks) if (mondayOf(parseDay(s)) === w) set.add(s);
  }
  return set;
}

export interface ScenarioOutput { rows: ForecastRow[]; impacts: ScenarioImpact[]; assumptions: string[] }

export function applyScenario(
  baseline: ForecastRow[],
  cfg: ScenarioConfig,
  settings: Settings,
): ScenarioOutput {
  const rows = baseline.filter(r => r.scenario_name === 'Baseline');
  const weeks = [...new Set(rows.map(r => r.forecast_week))].sort();
  const holidaySet = cfg.holidayEnabled ? holidayWeeksInForecast(weeks, settings.holidays) : new Set<string>();
  const denguePct = cfg.dengueLevel === 'custom' ? cfg.dengueCustomPct : DENGUE_LEVELS[cfg.dengueLevel];
  const factors: Record<string, Record<Metric, number>> = {};

  for (let wi = 0; wi < weeks.length; wi++) {
    const week = weeks[wi];
    const dengue = wi < cfg.dengueWeeks ? denguePct / 100 : 0;
    const promo = cfg.promotionEnabled && wi < cfg.promotionWeeks ? cfg.promotionPct / 100 : 0;
    const price = cfg.priceEnabled ? cfg.pricePct / 100 : 0;
    const elast = cfg.priceEnabled ? cfg.elasticity * price : 0;
    const hol = holidaySet.has(week) ? cfg.holidayDemandPct / 100 : 0;
    let fOpd = 1 + dengue * 0.6 + promo + elast + hol;
    let fAdm = 1 + dengue * 0.85 + promo * 0.35 + elast * 0.5 + hol * 0.5;
    let fLab = 1 + dengue * 1.1 + promo * 0.5 + elast * 0.5 + hol * 0.4;
    let fBill = 1 + dengue * 0.5 + promo * 0.7 + price * (1 + cfg.elasticity) + elast * 0.7 + hol * 0.5;
    if (!cfg.combined) {
      // Only the first active family is applied.
      if (dengue > 0) { fAdm = 1 + dengue * 0.85; fLab = 1 + dengue * 1.1; fBill = 1 + dengue * 0.5; }
      else if (promo > 0) { fAdm = 1; fLab = 1; fBill = 1 + promo * 0.7; }
      else if (cfg.priceEnabled) { fOpd = 1 + elast; fAdm = 1 + elast * 0.5; fLab = 1 + elast * 0.5; }
      else if (hol !== 0) { fAdm = 1 + hol * 0.5; fLab = 1 + hol * 0.4; fBill = 1 + hol * 0.5; }
    }
    factors[week] = {
      opd: Math.max(0, fOpd), admissions: Math.max(0, fAdm), lab: Math.max(0, fLab), billing: Math.max(0, fBill),
    };
  }

  const adjusted: ForecastRow[] = rows.map(r => {
    let f = factors[r.forecast_week][r.metric];
    // Dengue-specific segments receive the full outbreak uplift.
    if (r.diagnosis_group === 'Dengue' && cfg.dengueLevel !== 'none' && cfg.dengueWeeks > 0) {
      const wi = weeks.indexOf(r.forecast_week);
      if (wi < cfg.dengueWeeks) f *= 1 + denguePct / 100;
    }
    const scale = (v: number) => Math.max(0, v * f);
    return {
      ...r, scenario_name: cfg.name,
      forecast_value: scale(r.forecast_value),
      lower_80: scale(r.lower_80), upper_80: scale(r.upper_80),
      lower_95: scale(r.lower_95), upper_95: scale(r.upper_95),
    };
  });

  const network = (metric: Metric, week: string, arr: ForecastRow[]) => arr
    .filter(r => r.metric === metric && r.forecast_week === week && r.hospital_id === 'ALL' && r.department === 'All Departments' && r.diagnosis_group === 'All Diagnoses')
    .reduce((a, r) => a + r.forecast_value, 0);

  const impacts: ScenarioImpact[] = weeks.map(week => {
    const b = { opd: network('opd', week, rows), admissions: network('admissions', week, rows), lab: network('lab', week, rows), billing: network('billing', week, rows) };
    const a = { opd: network('opd', week, adjusted), admissions: network('admissions', week, adjusted), lab: network('lab', week, adjusted), billing: network('billing', week, adjusted) };
    const dAdm = a.admissions - b.admissions;
    return {
      week,
      baselineOpd: b.opd, adjustedOpd: a.opd,
      baselineAdmissions: b.admissions, adjustedAdmissions: a.admissions,
      baselineLab: b.lab, adjustedLab: a.lab,
      baselineBilling: b.billing, adjustedBilling: a.billing,
      additionalBeds: (dAdm * settings.avgStay) / (7 * Math.max(0.1, settings.occupancy)),
      additionalDoctors: (a.opd - b.opd) / Math.max(1, settings.doctorThroughput),
      additionalNurses: (dAdm * settings.nurseHoursPerAdmission) / Math.max(1, settings.nurseHoursWeek),
      additionalTechnicians: (a.lab - b.lab) / Math.max(1, settings.testsPerTechWeek),
    };
  });
  return { rows: adjusted, impacts, assumptions: scenarioAssumptions(cfg) };
}

export function scenarioCSV(impacts: ScenarioImpact[], name: string): Record<string, unknown>[] {
  return impacts.map(i => ({
    scenario_name: name, forecast_week: i.week,
    baseline_opd: +i.baselineOpd.toFixed(2), adjusted_opd: +i.adjustedOpd.toFixed(2),
    baseline_admissions: +i.baselineAdmissions.toFixed(2), adjusted_admissions: +i.adjustedAdmissions.toFixed(2),
    baseline_lab_tests: +i.baselineLab.toFixed(2), adjusted_lab_tests: +i.adjustedLab.toFixed(2),
    baseline_billing_inr: +i.baselineBilling.toFixed(2), adjusted_billing_inr: +i.adjustedBilling.toFixed(2),
    additional_beds: +i.additionalBeds.toFixed(2), additional_doctors: +i.additionalDoctors.toFixed(2),
    additional_nurses: +i.additionalNurses.toFixed(2), additional_technicians: +i.additionalTechnicians.toFixed(2),
  }));
}
