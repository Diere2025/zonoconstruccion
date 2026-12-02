type SupplierPaymentName = {
  reversed_at?: string | null;
  suppliers?: { name: string | null } | null;
};

export type MovementWithRecipient = {
  type: string;
  category: string;
  employees?: { full_name: string | null } | null;
  financial_operations?: {
    operation_type: string;
    status: string;
    financial_people?: { full_name: string | null } | null;
    detail?: { beneficiary?: string; supplier_name?: string } | null;
  } | null;
  supplier_payments?: SupplierPaymentName[] | null;
};

export function treasuryMovementRecipient(movement: MovementWithRecipient, classifiedPerson?: string) {
  const operation = movement.financial_operations;
  const person = classifiedPerson?.trim() || '';
  if (movement.type !== 'egreso') return person;

  const payments = movement.supplier_payments ?? [];
  const currentPayments = payments.filter(payment => !payment.reversed_at);
  // A cancelled supplier payment keeps its last recipient for the original row.
  const lastReversal = operation?.operation_type === 'supplier_payment' && operation.status === 'cancelled'
    ? payments.reduce((latest, payment) => Math.max(latest, Date.parse(payment.reversed_at || '') || 0), 0)
    : 0;
  const relevantPayments = lastReversal && !currentPayments.length
    ? payments.filter(payment => Date.parse(payment.reversed_at || '') === lastReversal)
    : currentPayments;
  const supplierNames = Array.from(new Set(relevantPayments
    .map(payment => payment.suppliers?.name?.trim())
    .filter(Boolean))).join(' | ');
  if (operation?.operation_type === 'supplier_payment' || movement.category === 'Proveedores' || supplierNames) {
    return supplierNames || operation?.detail?.supplier_name?.trim() || person;
  }

  return movement.employees?.full_name?.trim()
    || operation?.financial_people?.full_name?.trim()
    || operation?.detail?.beneficiary?.trim()
    || person;
}
