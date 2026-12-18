"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { fieldClass } from './OperationFields';
import { supplierPreferences, type SupplierOption, type SupplierPreferences } from '@/lib/financialOperations/supplierFrequency';

const storageKey = 'movimientos-supplier-preferences-v1';
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim();

export default function SupplierPicker({
  suppliers,
  value,
  onChange,
}: {
  suppliers: SupplierOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [preferences, setPreferences] = useState<SupplierPreferences>(() => supplierPreferences(null, suppliers));
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const ordered = useMemo(() => {
    const freqRank = new Map(preferences.frequent.map((id, i) => [id, i]));
    const hidden = new Set(preferences.hidden);
    return suppliers
      .filter(s => !hidden.has(s.id) || s.id === value)
      .sort((a, b) => {
        const fa = freqRank.get(a.id), fb = freqRank.get(b.id);
        if (fa !== undefined && fb !== undefined) return fa - fb;
        if (fa !== undefined) return -1;
        if (fb !== undefined) return 1;
        return a.name.localeCompare(b.name, 'es');
      });
  }, [suppliers, preferences, value]);

  const rows = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return ordered.slice(0, 80);
    return ordered.filter(s => words.every(w => normalize(s.name).includes(w))).slice(0, 80);
  }, [ordered, query]);

  const selected = suppliers.find(s => s.id === value);

  const toggleOpen = () => {
    if (!open) {
      let saved: unknown = null;
      try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { /* ignore */ }
      setPreferences(supplierPreferences(saved, suppliers));
      setQuery('');
      setOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    } else {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-0">
      <span className="mb-1 block text-xs font-semibold text-slate-700">Proveedor</span>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Seleccionar proveedor"
        onClick={toggleOpen}
        className={`${fieldClass} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`min-w-0 truncate ${selected ? 'text-slate-800' : 'text-slate-400'}`}>
          {selected?.name || 'Seleccionar proveedor'}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div role="listbox" aria-label="Proveedor" className="absolute left-0 right-0 top-full z-[120] mt-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              aria-label="Buscar proveedor"
              placeholder="Buscar proveedor…"
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (rows[0]) { onChange(rows[0].id); setOpen(false); }
                }
              }}
            />
          </div>
          <div className="max-h-60 overflow-y-auto overscroll-contain space-y-0.5">
            {rows.map(s => (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={value === s.id}
                onClick={() => { onChange(s.id); setOpen(false); }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs ${value === s.id ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                <span className="min-w-0 truncate">{s.name}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400">
                  {Boolean(s.recent_payment_count) && `${s.recent_payment_count} ${s.recent_payment_count === 1 ? 'pago' : 'pagos'}`}
                  {value === s.id && <Check className="h-3.5 w-3.5 text-brand-600" />}
                </span>
              </button>
            ))}
            {!rows.length && <p className="px-2.5 py-3 text-xs text-slate-500">Sin proveedores para esta búsqueda.</p>}
          </div>
          {!query && ordered.length > 80 && (
            <p className="mt-1 border-t border-slate-100 px-2.5 pt-1 text-[11px] text-slate-400">Mostrando 80 de {ordered.length} · escribí para filtrar</p>
          )}
        </div>
      )}
    </div>
  );
}
