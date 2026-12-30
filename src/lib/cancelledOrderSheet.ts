export type SheetCellValue = string | number | boolean;

/** Rows read from Cancelados!B2:D: reason in B, order code in D. */
export function logisticsCancellationReasons(rows: SheetCellValue[][]): Map<string, string> {
  const reasons = new Map<string, string>();
  for (const row of rows) {
    for (const code of String(row[2] || '').split(/[\\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean)) {
      const reason = String(row[0] || '').trim();
      if (reason || !reasons.has(code)) reasons.set(code, reason);
    }
  }
  return reasons;
}

export function logisticsCancellationReason(reasons: Map<string, string>, legacyCode: string): string {
  const codes = [...new Set(legacyCode.split(/[\\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  const details = codes.map(code => {
    const reason = reasons.has(code)
      ? reasons.get(code) || 'Sin motivo informado en la hoja de Cancelados de Logística'
      : 'Pedido no encontrado en hoja de Cancelados de Logística';
    return codes.length > 1 ? `${code}: ${reason}` : reason;
  });
  return `Anulado por Logística. ${details.join(' / ') || 'Pedido no encontrado en hoja de Cancelados de Logística'}`;
}

export function cancellationMonthSerial(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit'
  }).formatToParts(now);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
  const month = value('month');
  // Cancelados muestra el número del mes como día: 09septiembre, 10octubre.
  return Math.round((Date.UTC(value('year'), month - 1, month) - Date.UTC(1899, 11, 30)) / 86400000);
}

/** Scans Cancelados!A3:D to find existing order codes (col D) and the true last occupied row. */
export function scanCancelledArchiveRows(
  rowsAtoD: SheetCellValue[][],
  startRowNumber = 3
): { existing: Map<string, number>; lastOccupiedRow: number } {
  const existing = new Map<string, number>();
  let lastOccupiedRow = startRowNumber - 1;
  rowsAtoD.forEach((row, index) => {
    const rowNumber = startRowNumber + index;
    if (row.some(cell => String(cell ?? '').trim() !== '')) {
      lastOccupiedRow = rowNumber;
    }
    const code = String(row[3] || '').trim().toUpperCase();
    if (code && !existing.has(code)) existing.set(code, rowNumber);
  });
  return { existing, lastOccupiedRow };
}

/** Returns 0-based destination column indices missing formulas expected from Entregas Actual. */
export function missingCancelledFormulaColumns(
  sourceFormulas: SheetCellValue[],
  destinationFormulas: SheetCellValue[]
): number[] {
  const missing: number[] = [];
  for (let index = 0; index < sourceFormulas.length; index++) {
    if (!String(sourceFormulas[index] || '').startsWith('=')) continue;
    const destinationIndex = index + 3;
    if (!String(destinationFormulas[destinationIndex] || '').startsWith('=')) {
      missing.push(destinationIndex);
    }
  }
  return missing;
}

/** Finds the most recent row in Cancelados that carries all formulas required by the source row. */
export function findCancelledTemplateRow(
  candidateRows: SheetCellValue[][],
  startRowNumber: number,
  sourceFormulas: SheetCellValue[]
): number | undefined {
  const hasSourceFormulas = sourceFormulas.some(value => String(value || '').startsWith('='));
  for (let index = candidateRows.length - 1; index >= 0; index--) {
    const candidate = candidateRows[index] || [];
    if (hasSourceFormulas) {
      if (missingCancelledFormulaColumns(sourceFormulas, candidate).length === 0) {
        return startRowNumber + index;
      }
    } else if (candidate.some((value, colIdx) => colIdx >= 3 && String(value || '').startsWith('='))) {
      return startRowNumber + index;
    }
  }
  return undefined;
}

/** Maps the current delivery row (A onward) into Cancelados (D onward). */
export function cancelledRowCells(
  sourceValues: SheetCellValue[],
  sourceFormulas: SheetCellValue[],
  destinationFormulas: SheetCellValue[],
  code: string,
  reason: string,
  monthSerial: number
): Array<{ columnIndex: number; value: SheetCellValue }> {
  const cells: Array<{ columnIndex: number; value: SheetCellValue }> = [
    { columnIndex: 0, value: 'Ventas' },
    { columnIndex: 1, value: reason.trim() || 'Sin motivo' },
    { columnIndex: 2, value: monthSerial }
  ];
  const totalDestinationColumns = Math.max(sourceValues.length + 3, destinationFormulas.length);
  for (let destinationIndex = 3; destinationIndex < totalDestinationColumns; destinationIndex++) {
    const index = destinationIndex - 3;
    const formula = String(sourceFormulas[index] || '');
    const destinationFormula = String(destinationFormulas[destinationIndex] || '');
    if (formula.startsWith('=') || destinationFormula.startsWith('=')) continue;
    const value = index === 0 ? code : index === 15 ? '❌ Anulado' : sourceValues[index];
    if (value === undefined || value === null || value === '') {
      // Clear stale literal values copied from the template row via PASTE_FORMULA.
      if (destinationFormula !== '') {
        cells.push({ columnIndex: destinationIndex, value: '' });
      }
      continue;
    }
    cells.push({ columnIndex: destinationIndex, value });
  }
  return cells;
}
