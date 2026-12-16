'use client';
import { PLASTIC_BAG_KG, bagsToKg, kgToBags, type PurchaseUnit } from '@/lib/purchaseUnits';

export default function PurchaseQuantityInput({
  name,
  unit,
  quantity,
  onChange,
}: {
  name: string;
  unit: PurchaseUnit;
  quantity: number;
  onChange: (value: number) => void;
}) {
  if (unit !== 'kg') {
    return (
      <div className="inline-flex items-center gap-1.5">
        <input
          aria-label={`Unidades de ${name}`}
          type="number"
          min={1}
          step={1}
          required
          value={quantity || ''}
          onChange={e => onChange(Number(e.target.value))}
          className="w-20 rounded-lg border px-2 py-1 text-right text-xs text-slate-900"
        />
      </div>
    );
  }
  const bags = quantity > 0 ? kgToBags(quantity) : 0;
  return (
    <div className="inline-flex flex-col items-end gap-1">
      <div className="inline-flex items-center gap-1.5">
        <input
          aria-label={`Kilos de ${name}`}
          type="number"
          min={0.001}
          step="any"
          required
          value={quantity || ''}
          onChange={e => onChange(Number(e.target.value))}
          className="w-20 rounded-lg border px-2 py-1 text-right text-xs text-slate-900"
        />
        <span className="text-xs font-normal text-slate-500">kg</span>
      </div>
      <div className="inline-flex items-center gap-1 text-[10px] font-normal text-slate-500">
        <input
          aria-label={`Bolsas de ${name}`}
          type="number"
          min={0}
          step="any"
          placeholder="0"
          value={bags || ''}
          onChange={e => {
            const val = Number(e.target.value);
            onChange(Number.isFinite(val) && val > 0 ? bagsToKg(val) : 0);
          }}
          className="w-16 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right text-[10px] text-slate-700"
        />
        <span>bolsas ({PLASTIC_BAG_KG} kg)</span>
      </div>
    </div>
  );
}
