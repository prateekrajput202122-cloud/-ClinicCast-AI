import type { ForecastRow, Metric, PlanningRow, Settings } from './types';

function networkValue(rows: ForecastRow[], week: string, metric: Metric): number {
  return rows.filter(r => r.forecast_week === week && r.metric === metric && r.hospital_id === 'ALL' && r.department === 'All Departments' && r.diagnosis_group === 'All Diagnoses')
    .reduce((a, r) => a + r.forecast_value, 0);
}

export function buildPlanning(rows: ForecastRow[], settings: Settings): PlanningRow[] {
  const weeks = [...new Set(rows.map(r => r.forecast_week))].sort();
  return weeks.map(week => {
    const opd = networkValue(rows, week, 'opd');
    const admissions = networkValue(rows, week, 'admissions');
    const labTests = networkValue(rows, week, 'lab');
    const billing = networkValue(rows, week, 'billing');
    const requiredBeds = (admissions * settings.avgStay) / (7 * Math.max(0.1, settings.occupancy));
    const doctors = opd / Math.max(1, settings.doctorThroughput);
    const nurses = (admissions * settings.nurseHoursPerAdmission) / Math.max(1, settings.nurseHoursWeek);
    const technicians = labTests / Math.max(1, settings.testsPerTechWeek);
    const supportStaff = opd / Math.max(1, settings.supportThroughput);
    const eligible = opd + admissions;
    const followUpCalls = eligible * (settings.followUpPct / 100);
    const callStaff = followUpCalls / Math.max(1, settings.callsPerStaffWeek);
    const capacityGap = requiredBeds - settings.existingBeds;
    const labGap = labTests - settings.labCapacity;
    const actions: string[] = [];
    if (capacityGap > 0) actions.push(`Add ${Math.ceil(capacityGap)} beds / defer elective admissions`);
    else actions.push('Bed capacity sufficient');
    if (labGap > 0) actions.push(`+${Math.ceil(labGap / Math.max(1, settings.testsPerTechWeek))} lab technicians`);
    if (doctors > settings.existingBeds * 0.25) actions.push('Review doctor rota');
    if (callStaff > 8) actions.push(`Schedule ${Math.ceil(callStaff)} follow-up call staff`);
    if (settings.holidays.some(h => week >= h.date.slice(0, 8) && week <= h.date)) actions.push('Holiday capacity buffer');
    return {
      week, opd, admissions, requiredBeds, doctors, nurses, labTests, followUpCalls,
      capacityGap, recommendedAction: actions.join('; '), existingBeds: settings.existingBeds,
      technicians, supportStaff, billing,
    };
  });
}

export function planningCSV(rows: PlanningRow[]): Record<string, unknown>[] {
  return rows.map(r => ({
    Week: r.week, OPD: +r.opd.toFixed(1), Admissions: +r.admissions.toFixed(1),
    Required_Beds: +r.requiredBeds.toFixed(1), Doctors: +r.doctors.toFixed(1),
    Nurses: +r.nurses.toFixed(1), Lab_Tests: +r.labTests.toFixed(1),
    Follow_up_Calls: +r.followUpCalls.toFixed(1), Capacity_Gap: +r.capacityGap.toFixed(1),
    Recommended_Action: r.recommendedAction, Existing_Beds: r.existingBeds,
    Technicians: +r.technicians.toFixed(1), Support_Staff: +r.supportStaff.toFixed(1),
    Billing_INR: +r.billing.toFixed(2),
  }));
}

export function planningAlerts(rows: PlanningRow[], settings: Settings): { label: string; detail: string; severity: 'warn' | 'ok' }[] {
  if (!rows.length) return [];
  const maxBeds = Math.max(...rows.map(r => r.requiredBeds));
  const maxLab = Math.max(...rows.map(r => r.labTests));
  const maxDoctors = Math.max(...rows.map(r => r.doctors));
  const totalCalls = rows.reduce((a, r) => a + r.followUpCalls, 0);
  return [
    { label: 'Bed capacity', detail: `Peak requirement ${Math.ceil(maxBeds)} beds vs ${settings.existingBeds} available (${maxBeds > settings.existingBeds ? 'shortage' : 'adequate'}).`, severity: maxBeds > settings.existingBeds ? 'warn' : 'ok' },
    { label: 'Laboratory', detail: `Peak ${Math.round(maxLab).toLocaleString('en-IN')} tests/week vs ${settings.labCapacity.toLocaleString('en-IN')} capacity.`, severity: maxLab > settings.labCapacity ? 'warn' : 'ok' },
    { label: 'Doctors', detail: `Peak ${Math.ceil(maxDoctors)} doctor FTE required at ${settings.doctorThroughput} visits/FTE/week.`, severity: 'ok' },
    { label: 'Follow-up calls', detail: `${Math.round(totalCalls).toLocaleString('en-IN')} calls over 13 weeks at ${settings.followUpPct}% of eligible aggregated encounters.`, severity: 'ok' },
  ];
}
