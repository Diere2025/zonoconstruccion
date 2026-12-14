export const charges = ['SUSS', 'Autónomos', 'Prepaga', 'Otras cargas'] as const;
export type Kind = 'Mensual' | 'Eventual' | (typeof charges)[number];
export type Person = {
  id: string;
  full_name: string;
  base_salary: number;
  is_active: boolean;
  temporary: boolean;
};
export const fields = {
  base: 'Sueldo básico',
  hours: 'Jornada (hs)',
  attendance: 'Presentismo',
  travel: 'Viáticos',
  fixed: 'Extra fijo',
  units: 'Jornales u horas',
  rate: 'Valor unitario',
  absent: 'Ausencias (días)',
  overtime50: 'Hs extra 50 %',
  overtime100: 'Hs extra 100 %',
  holidays: 'Feriados trabajados',
  vacation: 'Vacaciones (días)',
  productivity: 'Productividad base',
  bonus: 'Premios',
  sales: 'Facturación personal',
  percent: 'Comisión (%)',
  extra: 'Otros extras',
  discount: 'Descuentos',
  withholding: 'Retenciones',
  sac: 'SAC a pagar',
  sacExpense: 'SAC sin provisionar',
  charge: 'Importe de la carga',
  included: 'Retenciones incluidas',
};
export type Field = keyof typeof fields;
export type Line = Record<Field, number> & {
  key: string;
  name: string;
  kind: Kind;
  area: string;
  agreement: string;
  notes: string;
  reserve: boolean;
};
export type Payment = {
  id: string;
  code: string;
  day: string;
  amount: number;
  concept: string;
  employee_id: string | null;
  target: string | null;
  manual: boolean;
  payroll: boolean;
  period: string | null;
  kind: string | null;
};
export type MonthData = {
  stale: { transaction_id: string; target: string }[];
  lines: Line[];
  previous: Line[];
  people: Person[];
  payments: Payment[];
  version: number;
  closed: boolean;
};
export const monthly: Field[] = ['base', 'hours', 'attendance', 'travel', 'fixed'];
export const events: Field[] = ['absent', 'overtime50', 'overtime100', 'holidays', 'vacation', 'productivity'];
export const additions: Field[] = [
  'bonus',
  'sales',
  'percent',
  'extra',
  'discount',
  'withholding',
  'sac',
  'sacExpense',
];
export function lineFields(kind: Kind): Field[] {
  if (kind === 'Mensual') return [...monthly, ...events, ...additions];
  if (kind === 'Eventual') return ['units', 'rate', 'travel', ...additions];
  return ['charge', 'included'];
}
export function newLine(person: Person | undefined, kind: Kind): Line {
  const numbers = Object.fromEntries(Object.keys(fields).map((k) => [k, 0])) as Record<Field, number>;
  return {
    ...numbers,
    key: person?.id ?? kind,
    name: person?.full_name ?? kind,
    kind,
    area: '',
    agreement: '',
    notes: '',
    reserve: kind === 'Mensual',
    ...(kind === 'Mensual'
      ? { hours: 8, base: Number(person?.base_salary || 0) }
      : kind === 'Eventual'
        ? { units: 1 }
        : {}),
  };
}
export function carryForward(previous: Line, person: Person) {
  const row = newLine(person, 'Mensual');
  for (const key of monthly) row[key] = previous[key];
  return { ...row, area: previous.area, agreement: previous.agreement, reserve: previous.reserve };
}
export const cents = (n: number) => Math.round(n * 100);
export const isCharge = (l: Line) => l.kind !== 'Mensual' && l.kind !== 'Eventual';
export function calculate(l: Line) {
  // Use the unrounded hourly rate for both overtime bands. Round each payable item once.
  const salary = l.kind === 'Mensual',
    basic = salary ? cents(l.base) : 0;
  const attendance = salary && !l.absent ? cents(l.attendance) : 0;
  const day = (basic + attendance) / 30,
    hourly = day / (l.hours || 1);
  const parts: Record<string, number> = isCharge(l)
    ? { [l.kind]: cents(l.charge) }
    : {
        ...(salary
          ? {
              Básico: basic,
              Presentismo: attendance,
              Ausencias: -Math.round((basic * l.absent) / 30),
              'Extras 50 %': Math.round(
                ((basic + attendance) * cents(l.overtime50)) / (20 * (cents(l.hours) || 100)),
              ),
              'Extras 100 %': Math.round(
                ((basic + attendance) * cents(l.overtime100)) / (15 * (cents(l.hours) || 100)),
              ),
              Feriados: Math.round(((basic + attendance) * l.holidays) / 30),
              'Plus vacacional': Math.round(((basic + attendance) * l.vacation) / 150),
              Productividad: cents(l.productivity) * (l.absent ? 1 : 2),
              'Extra fijo': cents(l.fixed),
            }
          : { 'Trabajo eventual': Math.round((cents(l.rate) * cents(l.units)) / 100) }),
        Premios: cents(l.bonus),
        Viáticos: cents(l.travel),
        Comisiones: Math.round((cents(l.sales) * cents(l.percent)) / 10000),
        'Otros extras': cents(l.extra),
        Descuentos: -cents(l.discount),
        Retenciones: -cents(l.withholding),
      };
  const net = Object.values(parts).reduce((a, b) => a + b, 0);
  const reserve = l.reserve ? Math.round(net / 12) : 0;
  return {
    parts,
    net,
    reserve,
    due: net + cents(l.sac),
    cost: net + cents(l.withholding) + reserve + cents(l.sacExpense) - cents(l.included),
    hourly: Math.round(hourly),
  };
}
export function validateMonth(month: unknown): string {
  if (typeof month !== 'string' || !/^20[2-9]\d-(0[1-9]|1[0-2])$/.test(month)) throw Error('Período inválido.');
  return month;
}
export function validateLines(input: unknown, people: Person[], existing: Line[], closing: boolean) {
  if (!Array.isArray(input) || input.length > 500 || (!input.length && closing))
    throw Error('Revisá la nómina del mes.');
  const seen = new Set<string>();
  const result = input.map((raw: Line) => {
    if (!raw || !['Mensual', 'Eventual', ...charges].includes(raw.kind) || seen.has(raw.key))
      throw Error('Concepto inválido o persona repetida.');
    seen.add(raw.key);
    const charge = isCharge(raw),
      person = people.find((p) => p.id === raw.key),
      old = existing.find((l) => l.key === raw.key);
    if ((old && old.kind !== raw.kind) || (charge ? raw.key !== raw.kind : !person?.is_active && !old))
      throw Error('Seleccioná una persona habilitada.');
    const line = newLine(charge ? undefined : person, raw.kind);
    if (old) {
      line.key = old.key;
      line.name = old.name;
    }
    for (const key of ['notes', 'agreement', 'area'] as const) {
      if (typeof raw[key] !== 'string' || raw[key].length > (key === 'notes' ? 1000 : 100))
        throw Error('Revisá las observaciones, área y convenio.');
      line[key] = raw[key].trim();
    }
    if (typeof raw.reserve !== 'boolean' || (charge && raw.reserve)) throw Error('Provisión de SAC inválida.');
    line.reserve = raw.reserve;
    for (const k of lineFields(raw.kind)) {
      const n = raw[k],
        max =
          (
            {
              hours: 24,
              percent: 100,
              absent: 30,
              holidays: 31,
              vacation: 31,
              overtime50: 744,
              overtime100: 744,
              units: 10000,
            } as Partial<Record<Field, number>>
          )[k] ?? 1e10;
      if (
        !Number.isFinite(n) ||
        n < 0 ||
        n > max ||
        Math.abs(n * 100 - cents(n)) > 0.0005 ||
        ((k === 'hours' || k === 'units') && !n)
      )
        throw Error(line.name + ' · Revisá ' + fields[k] + '.');
      line[k] = n;
    }
    const { net, cost, due } = calculate(line);
    if (line.sacExpense > line.sac) throw Error('El SAC sin provisionar supera el SAC a pagar.');
    if (line.included > line.charge) throw Error('Las retenciones incluidas superan la carga.');
    if (net < 0 || cost > 1e13 || due > 1e13 || (closing && !cost && !due))
      throw Error(line.name + ' · Revisá el importe de la liquidación.');
    return line;
  });
  if (closing && result.reduce((total, row) => total + cents(row.included) - cents(row.withholding), 0) > 0)
    throw Error('Las cargas incluyen más retenciones que las registradas en la nómina.');
  return result;
}
export function accruals(lines: Line[]) {
  const totals: Partial<Record<'Sueldos' | 'Eventuales', number>> = {};
  for (const l of lines) {
    const category = l.kind === 'Eventual' ? 'Eventuales' : 'Sueldos';
    totals[category] = (totals[category] ?? 0) + calculate(l).cost;
    if (!Number.isSafeInteger(totals[category]) || totals[category] > 1e14)
      throw Error('El costo mensual supera el límite.');
  }
  return totals;
}
