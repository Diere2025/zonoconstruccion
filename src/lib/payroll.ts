export const charges = ['SUSS', 'Autónomos', 'Prepaga', 'Otras cargas'] as const;
export type Kind = 'Mensual' | 'Eventual' | (typeof charges)[number];
export type LineStatus = 'pending' | 'review' | 'ok';

export const AREA_SUGGESTIONS = [
  'Ventas',
  'Logística',
  'Producción',
  'Administración',
  'Tránsito',
  'Dirección',
  'Depósito',
  'Comercial',
] as const;

export const AGREEMENT_SUGGESTIONS = ['Fuera de Convenio', 'Comercio'] as const;

export const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export type EventualEntry = {
  id: string;
  date: string; // YYYY-MM-DD internal; always shown as DD/MM/YYYY
  detail: string;
  units: number;
  rate: number;
};

export type Person = {
  id: string;
  full_name: string;
  base_salary: number;
  is_active: boolean;
  temporary: boolean;
  role?: string | null;
  cuit?: string | null;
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
  commission: 'Comisiones ($)',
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
  status?: LineStatus;
  entries?: EventualEntry[];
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
  category?: string | null;
  account_name?: string | null;
};

export type WithdrawalInstallment = {
  order_id: string;
  order_code: string;
  employee_id: string;
  number: number;
  cadence: string;
  period_start: string;
  period_end: string;
  expected_on: string;
  amount: number;
  applied_at: string | null;
};

export type MonthData = {
  stale: { transaction_id: string; target: string }[];
  lines: Line[];
  previous: Line[];
  recentProfiles?: Record<string, Line>;
  people: Person[];
  payments: Payment[];
  withdrawals?: WithdrawalInstallment[];
  version: number;
  closed: boolean;
};

export const monthly: Field[] = ['base', 'hours', 'attendance', 'travel', 'fixed'];
export const events: Field[] = ['absent', 'overtime50', 'overtime100', 'holidays', 'vacation', 'productivity'];
export const additions: Field[] = [
  'bonus',
  'commission',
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
    agreement: kind === 'Mensual' ? 'Fuera de Convenio' : '',
    notes: '',
    reserve: kind === 'Mensual',
    status: 'pending',
    ...(kind === 'Mensual'
      ? { hours: 8, base: Number(person?.base_salary || 0) }
      : kind === 'Eventual'
        ? { units: 1, entries: [] }
        : {}),
  };
}

export function carryForward(previous: Line, person: Person): Line {
  const row = newLine(person, 'Mensual');
  for (const key of monthly) row[key] = previous[key];
  return {
    ...row,
    area: previous.area,
    agreement: previous.agreement,
    reserve: previous.reserve,
    status: 'pending',
  };
}

export const cents = (n: number) => Math.round(n * 100);
export const isCharge = (l: Line) => l.kind !== 'Mensual' && l.kind !== 'Eventual';

export function eventualWorkCents(l: Line): number {
  if (l.entries && l.entries.length > 0) {
    return l.entries.reduce((sum, entry) => sum + Math.round((cents(entry.rate) * cents(entry.units)) / 100), 0);
  }
  return Math.round((cents(l.rate) * cents(l.units)) / 100);
}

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
          : { 'Trabajo eventual': eventualWorkCents(l) }),
        Premios: cents(l.bonus),
        Viáticos: cents(l.travel),
        Comisiones: cents(l.commission || 0) + Math.round((cents(l.sales) * cents(l.percent)) / 10000),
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
    daily: Math.round(day),
    perfectAttendance: salary && !l.absent,
  };
}

export function validateMonth(month: unknown): string {
  if (typeof month !== 'string' || !/^20[2-9]\d-(0[1-9]|1[0-2])$/.test(month)) throw Error('Período inválido.');
  return month;
}

function validateEventualEntries(entries: unknown, lineName: string): EventualEntry[] {
  if (!Array.isArray(entries)) return [];
  if (entries.length > 200) throw Error(lineName + ' · Demasiadas jornadas cargadas.');
  return entries.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw Error(lineName + ' · Revisá las jornadas eventuales.');
    const e = raw as Partial<EventualEntry>;
    const date = typeof e.date === 'string' ? e.date.trim() : '';
    if (date && !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) {
      throw Error(lineName + ' · Fecha inválida en jornada #' + (index + 1) + '.');
    }
    const detail = typeof e.detail === 'string' ? e.detail.trim() : '';
    if (detail.length > 200) throw Error(lineName + ' · El detalle de jornada admite hasta 200 caracteres.');
    const units = Number(e.units);
    const rate = Number(e.rate);
    if (
      !Number.isFinite(units) ||
      units <= 0 ||
      units > 10000 ||
      Math.abs(units * 100 - cents(units)) > 0.0005 ||
      !Number.isFinite(rate) ||
      rate < 0 ||
      rate > 1e10 ||
      Math.abs(rate * 100 - cents(rate)) > 0.0005
    ) {
      throw Error(lineName + ' · Revisá cantidad y tarifa en jornada #' + (index + 1) + '.');
    }
    const id = typeof e.id === 'string' && e.id.trim() ? e.id.trim().slice(0, 64) : 'entry-' + (index + 1);
    return { id, date, detail, units, rate };
  });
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
    if (raw.status !== undefined) {
      if (!['pending', 'review', 'ok'].includes(raw.status)) throw Error('Estado de liquidación inválido.');
      line.status = raw.status;
    } else {
      line.status = old?.status ?? 'pending';
    }
    if (typeof raw.reserve !== 'boolean' || (charge && raw.reserve)) throw Error('Provisión de SAC inválida.');
    line.reserve = raw.reserve;
    if (raw.kind === 'Eventual' && Array.isArray(raw.entries) && raw.entries.length > 0) {
      line.entries = validateEventualEntries(raw.entries, line.name);
      const totalCents = eventualWorkCents(line);
      line.units = 1;
      line.rate = totalCents / 100;
    } else if (raw.kind === 'Eventual') {
      line.entries = [];
    } else {
      delete line.entries;
    }
    for (const k of lineFields(raw.kind)) {
      if (raw.kind === 'Eventual' && line.entries && line.entries.length > 0 && (k === 'units' || k === 'rate')) {
        continue;
      }
      const n = k === 'commission' && raw[k] === undefined ? 0 : raw[k],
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

const arsFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const arsRoundedFormatter = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'ARS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatArs(centsValue: number, options?: { compact?: boolean }): string {
  const value = centsValue / 100;
  return options?.compact ? arsRoundedFormatter.format(value) : arsFormatter.format(value);
}

export function formatPeriodName(month: string): string {
  const idx = Number(month.slice(5, 7)) - 1;
  const name = MONTH_NAMES[idx] ?? month.slice(5, 7);
  return `${name} ${month.slice(0, 4)}`;
}

export function formatPeriodShort(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(0, 4)}`;
}

export function formatDateDDMMYYYY(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Adjusts a line's discount or extra so its net balance becomes exactly 0 (rounding or carry-over).
 * balanceCents > 0 means the company still owes the employee; < 0 means overpaid.
 */
export function settleLineBalance(
  line: Line,
  balanceCents: number,
  reason: string,
): Line {
  if (!balanceCents) return line;
  const absAmount = Math.abs(balanceCents) / 100;
  const noteTag = `${reason} (${balanceCents > 0 ? '-' : '+'}${formatArs(Math.abs(balanceCents))})`;
  const notes = line.notes.trim() ? `${line.notes.trim()} · ${noteTag}` : noteTag;
  if (balanceCents > 0) {
    return {
      ...line,
      discount: Number((line.discount + absAmount).toFixed(2)),
      status: 'ok',
      notes,
    };
  }
  return {
    ...line,
    extra: Number((line.extra + absAmount).toFixed(2)),
    status: 'ok',
    notes,
  };
}

/**
 * Applies a carried-over balance from the previous period into a line in the next period.
 * balanceCents > 0 means the company owed the employee -> adds to `extra` in next period.
 * balanceCents < 0 means the employee was overpaid -> adds to `discount` in next period.
 */
export function applyCarryoverBalance(
  targetLine: Line,
  balanceCents: number,
  fromMonth: string,
): Line {
  if (!balanceCents) return targetLine;
  const absAmount = Math.abs(balanceCents) / 100;
  const fromLabel = formatPeriodShort(fromMonth);
  const noteTag = `Arrastre saldo ${fromLabel} (${balanceCents > 0 ? '+' : '-'}${formatArs(Math.abs(balanceCents))})`;
  const notes = targetLine.notes.trim() ? `${targetLine.notes.trim()} · ${noteTag}` : noteTag;
  if (balanceCents > 0) {
    return {
      ...targetLine,
      extra: Number((targetLine.extra + absAmount).toFixed(2)),
      notes,
    };
  }
  return {
    ...targetLine,
    discount: Number((targetLine.discount + absAmount).toFixed(2)),
    notes,
  };
}

export function buildLiquidationMessage(
  line: Line,
  periodLabel: string,
  paidCents = 0,
): string {
  const calc = calculate(line);
  const items = Object.entries(calc.parts)
    .filter(([, amount]) => amount !== 0)
    .map(([label, amount]) => {
      if (label === 'Ausencias' && line.absent) return `${label} (${line.absent} d): ${formatArs(amount)}`;
      if (label === 'Extras 50 %' && line.overtime50) return `${label} (${line.overtime50} hs): ${formatArs(amount)}`;
      if (label === 'Extras 100 %' && line.overtime100) return `${label} (${line.overtime100} hs): ${formatArs(amount)}`;
      if (label === 'Feriados' && line.holidays) return `${label} (${line.holidays} d): ${formatArs(amount)}`;
      if (label === 'Plus vacacional' && line.vacation) return `${label} (${line.vacation} d): ${formatArs(amount)}`;
      return `${label}: ${formatArs(amount)}`;
    });

  if (line.sac > 0) {
    items.push(`SAC: ${formatArs(cents(line.sac))}`);
  }

  const linesOut = [
    `Liquidación ${periodLabel} · ${line.name}`,
    `Tu neto a cobrar es de ${formatArs(calc.due)}.`,
    `Composición: ${items.join('; ')}.`,
  ];

  if (paidCents > 0) {
    const balance = calc.due - paidCents;
    linesOut.push(
      `Abonado / adelantos: ${formatArs(paidCents)} · ${
        balance > 0
          ? `Saldo pendiente: ${formatArs(balance)}`
          : balance < 0
            ? `Saldo a favor: ${formatArs(Math.abs(balance))}`
            : 'Saldado'
      }.`,
    );
  }

  if (line.notes.trim()) {
    linesOut.push(`Nota: ${line.notes.trim()}`);
  }

  return linesOut.join('\n');
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  if (/[";\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function buildPayrollCsv(month: string, lines: Line[], payments: Payment[]): string {
  const headers = [
    'Período',
    'Tipo',
    'Persona / Carga',
    'Área',
    'Convenio',
    'Jornada (hs)',
    'Básico',
    'Presentismo',
    'Ausencias (d)',
    'Desc. Ausencias',
    'Hs 50%',
    'Monto 50%',
    'Hs 100%',
    'Monto 100%',
    'Feriados (d)',
    'Monto Feriados',
    'Vacaciones (d)',
    'Plus Vacacional',
    'Productividad',
    'Premios',
    'Comisiones',
    'Extra Fijo',
    'Otros Extras',
    'Viáticos',
    'Descuentos',
    'Retenciones',
    'Neto / Carga',
    'SAC a pagar',
    'Total a pagar',
    'Abonado',
    'Saldo',
    'Provisión SAC',
    'Costo EERR',
    'Estado',
    'Notas',
  ];

  const periodStr = formatPeriodShort(month);
  const rows = lines.map((l) => {
    const c = calculate(l);
    const paid = payments.filter((p) => p.target === l.key).reduce((acc, p) => acc + cents(p.amount), 0);
    const balance = c.due - paid;
    const statusLabel = l.status === 'ok' ? 'OK' : l.status === 'review' ? 'Revisar' : 'Pendiente';
    return [
      periodStr,
      l.kind,
      l.name,
      l.area,
      l.agreement,
      l.kind === 'Mensual' ? l.hours : '',
      (c.parts['Básico'] ?? 0) / 100,
      (c.parts['Presentismo'] ?? 0) / 100,
      l.absent || 0,
      (c.parts['Ausencias'] ?? 0) / 100,
      l.overtime50 || 0,
      (c.parts['Extras 50 %'] ?? 0) / 100,
      l.overtime100 || 0,
      (c.parts['Extras 100 %'] ?? 0) / 100,
      l.holidays || 0,
      (c.parts['Feriados'] ?? 0) / 100,
      l.vacation || 0,
      (c.parts['Plus vacacional'] ?? 0) / 100,
      (c.parts['Productividad'] ?? 0) / 100,
      (c.parts['Premios'] ?? 0) / 100,
      (c.parts['Comisiones'] ?? 0) / 100,
      (c.parts['Extra fijo'] ?? 0) / 100,
      (c.parts['Otros extras'] ?? 0) / 100,
      (c.parts['Viáticos'] ?? 0) / 100,
      (c.parts['Descuentos'] ?? 0) / 100,
      (c.parts['Retenciones'] ?? 0) / 100,
      c.net / 100,
      (c.due - c.net) / 100,
      c.due / 100,
      paid / 100,
      balance / 100,
      c.reserve / 100,
      c.cost / 100,
      statusLabel,
      l.notes,
    ].map(escapeCsvCell);
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
}
