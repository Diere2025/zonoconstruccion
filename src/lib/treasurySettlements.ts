export type SettlementPaymentKind = "cash" | "electronic";

export interface SettlementPaymentInput {
  clientPaymentId: string;
  amount: number;
  kind: SettlementPaymentKind;
}

export interface SettlementExpenseInput {
  id?: string;
  type: "toll" | "extraordinary";
  amount: number;
  reference?: string;
  notes?: string;
}

export interface BanknoteCountInput {
  denomination: number;
  kind: "bill" | "coin";
  quantity: number;
}

export interface SettlementTotals {
  deliveriesTotal: number;
  electronicTotal: number;
  tollsTotal: number;
  extraordinaryTotal: number;
  expectedCash: number;
  countedCash: number;
  difference: number;
}

export const CHANGE_FUND_MOVEMENT_DETAIL = "Cambio (Rendir / Rendido)";
export const CHANGE_FUND_MOVEMENT_CATEGORY = "Fondos a rendir";
export const CHANGE_FUND_MOVEMENT_SUBCATEGORY = "Cambio Entregas";

export interface TreasuryMovementRow {
  date: string;
  detail: string;
  type: "Ingreso" | "Gasto";
  amount: number;
  category?: string;
  subCategory?: string;
}

export const SETTLEMENT_TOLERANCE = 300;

export const CASH_DENOMINATIONS: Array<{ denomination: number; kind: "bill" | "coin" }> = [
  { denomination: 20000, kind: "bill" },
  { denomination: 10000, kind: "bill" },
  { denomination: 2000, kind: "bill" },
  { denomination: 1000, kind: "bill" },
  { denomination: 500, kind: "bill" },
  { denomination: 200, kind: "bill" },
  { denomination: 100, kind: "bill" },
  { denomination: 50, kind: "bill" },
  { denomination: 20, kind: "bill" },
  { denomination: 10, kind: "bill" },
];

export function isElectronicPaymentMethod(name?: string | null): boolean {
  const normalized = (name || "").toLowerCase();
  return ["transfer", "point", "posnet", "tarjeta", "mercado pago", "qr", "debito", "crédito", "credito"]
    .some(term => normalized.includes(term));
}

export function calculateSettlementTotals(input: {
  payments: SettlementPaymentInput[];
  expenses: SettlementExpenseInput[];
  cashCounts: BanknoteCountInput[];
  changeFund: number;
  shortageRecovered: number;
}): SettlementTotals {
  const deliveriesTotal = input.payments.reduce((sum, payment) => sum + safeAmount(payment.amount), 0);
  const electronicTotal = input.payments
    .filter(payment => payment.kind === "electronic")
    .reduce((sum, payment) => sum + safeAmount(payment.amount), 0);
  const tollsTotal = input.expenses
    .filter(expense => expense.type === "toll")
    .reduce((sum, expense) => sum + safeAmount(expense.amount), 0);
  const extraordinaryTotal = input.expenses
    .filter(expense => expense.type === "extraordinary")
    .reduce((sum, expense) => sum + safeAmount(expense.amount), 0);
  const expectedCash = deliveriesTotal + safeAmount(input.changeFund) - tollsTotal - extraordinaryTotal - electronicTotal;
  const countedCash = input.cashCounts.reduce(
    (sum, count) => sum + safeAmount(count.denomination) * Math.max(0, Math.trunc(safeAmount(count.quantity))),
    0,
  );
  const difference = countedCash + safeAmount(input.shortageRecovered) - expectedCash;

  return {
    deliveriesTotal,
    electronicTotal,
    tollsTotal,
    extraordinaryTotal,
    expectedCash,
    countedCash,
    difference,
  };
}

export function getSettlementHealth(difference: number): "ok" | "shortage" | "overage" {
  if (difference < -SETTLEMENT_TOLERANCE) return "shortage";
  if (difference > SETTLEMENT_TOLERANCE) return "overage";
  return "ok";
}

export function buildSettlementMessage(input: {
  routeDate: string;
  difference: number;
  changeFund: number;
  tollsTotal: number;
  extraordinaryTotal: number;
}): string {
  const date = formatShortDate(input.routeDate);
  const difference = Math.round(input.difference);

  if (difference < -SETTLEMENT_TOLERANCE) {
    return [
      `⚠️Tenemos un faltante del ${date} de *${formatArs(Math.abs(difference))}*⚠️`,
      "Paso los gastos registrados:",
      `💵Efectivo entregado como cambio: *${formatArs(input.changeFund)}*`,
      `🎟️Gastos en peajes: *${formatArs(input.tollsTotal)}*`,
      `🛣️Otros gastos: *${formatArs(input.extraordinaryTotal)}*`,
    ].join("\n");
  }

  if (difference > SETTLEMENT_TOLERANCE) {
    return `La rendición del ${date} tiene un sobrante de *${formatArs(difference)}*. Queda registrada para revisión.`;
  }

  return `*La rendición del ${date} dio OK✅*`;
}

export function isChangeFundMovement(detailOrConcept?: string | null): boolean {
  const normalized = (detailOrConcept || "").trim().toLowerCase();
  return normalized.startsWith("cambio (rendir / rendido)") || normalized.startsWith("cambio (rendir/rendido)");
}

export function resolveTreasuryMovementClassification(input: {
  type?: string | null;
  detail?: string | null;
  concept?: string | null;
  category?: string | null;
  subCategory?: string | null;
}): { category: string; subCategory: string } {
  const isExpense = input.type === "Gasto" || input.type === "egreso";
  const text = `${input.detail || ""} ${input.concept || ""}`.trim();
  const isToll = text.toLowerCase().includes("peaje");
  const isChangeFund = !isExpense && (isChangeFundMovement(input.detail) || isChangeFundMovement(input.concept));

  let defaultCategory = "Recaudación";
  let defaultSubCategory = "Venta - Recorridos";

  if (isExpense) {
    if (isToll) {
      defaultCategory = "Gasto Peajes";
      defaultSubCategory = "Peajes";
    } else {
      defaultCategory = "Gastos Operativos";
      defaultSubCategory = "Extraordinario";
    }
  } else if (isChangeFund) {
    defaultCategory = CHANGE_FUND_MOVEMENT_CATEGORY;
    defaultSubCategory = CHANGE_FUND_MOVEMENT_SUBCATEGORY;
  }

  return {
    category: (input.category || "").trim() || defaultCategory,
    subCategory: (input.subCategory || "").trim() || defaultSubCategory,
  };
}

export function buildTreasuryMovementRows(input: {
  movementDate: string;
  countedCash: number;
  changeFund?: number;
  expenses: SettlementExpenseInput[];
  shortageRecovered: number;
}): TreasuryMovementRow[] {
  const rows: TreasuryMovementRow[] = [];
  const expenses = input.expenses.filter(expense => safeAmount(expense.amount) > 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + safeAmount(expense.amount), 0);
  const tollsTotal = expenses
    .filter(expense => expense.type === "toll")
    .reduce((sum, expense) => sum + safeAmount(expense.amount), 0);

  const countedCash = Math.max(0, safeAmount(input.countedCash));
  const changeFund = Math.max(0, safeAmount(input.changeFund ?? 0));

  if (countedCash > 0) {
    const changeReturnAmount = changeFund > 0 ? roundAmount(Math.min(countedCash, changeFund)) : 0;
    const collectionCashAmount = roundAmount(Math.max(0, countedCash - changeReturnAmount));

    if (collectionCashAmount > 0) {
      rows.push({
        date: input.movementDate,
        detail: "Rendición Flete Externo",
        type: "Ingreso",
        amount: collectionCashAmount,
        category: "Recaudación",
        subCategory: "Venta - Recorridos",
      });
    }

    if (changeReturnAmount > 0) {
      rows.push({
        date: input.movementDate,
        detail: CHANGE_FUND_MOVEMENT_DETAIL,
        type: "Ingreso",
        amount: changeReturnAmount,
        category: CHANGE_FUND_MOVEMENT_CATEGORY,
        subCategory: CHANGE_FUND_MOVEMENT_SUBCATEGORY,
      });
    }
  }

  if (expenseTotal > 0) {
    rows.push({
      date: input.movementDate,
      detail: "Rendición Flete Externo",
      type: "Ingreso",
      amount: expenseTotal,
      category: "Recaudación",
      subCategory: "Venta - Recorridos",
    });
  }

  if (tollsTotal > 0) {
    rows.push({
      date: input.movementDate,
      detail: "Gastos peajes",
      type: "Gasto",
      amount: tollsTotal,
      category: "Gasto Peajes",
      subCategory: "Peajes",
    });
  }

  expenses
    .filter(expense => expense.type === "extraordinary")
    .forEach(expense => {
      rows.push({
        date: input.movementDate,
        detail: expense.reference?.trim() || "Gasto extraordinario",
        type: "Gasto",
        amount: safeAmount(expense.amount),
        category: "Gastos Operativos",
        subCategory: "Extraordinario",
      });
    });

  if (safeAmount(input.shortageRecovered) > 0) {
    rows.push({
      date: input.movementDate,
      detail: "Ingreso de faltante",
      type: "Ingreso",
      amount: safeAmount(input.shortageRecovered),
      category: "Recaudación",
      subCategory: "Venta - Recorridos",
    });
  }

  return rows;
}

export function treasuryMovementRowsToTsv(rows: TreasuryMovementRow[]): string {
  const amountFormatter = new Intl.NumberFormat("es-AR", {
    useGrouping: false,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return rows
    .map(row => [row.date, row.detail, row.type, amountFormatter.format(row.amount)].join("\t"))
    .join("\n");
}

export function formatArgentinaDate(dateInput: string | Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(typeof dateInput === "string" ? new Date(dateInput) : dateInput);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.day}/${values.month}/${values.year}`;
}

function safeAmount(value: number): number {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function roundAmount(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatShortDate(dateInput: string): string {
  const [year, month, day] = dateInput.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}` : dateInput;
}

function formatArs(value: number): string {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(value).replace(/\s+/g, "");
}
