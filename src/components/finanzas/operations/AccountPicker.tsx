"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { fieldClass } from './OperationFields';

type Account = { id: string; name: string; currency: string; type?: string };
type Preferences = { frequent: string[]; hidden: string[] };
const storageKey = 'movimientos-account-preferences-v1';

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim();

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (saved && Array.isArray(saved.frequent) && Array.isArray(saved.hidden)) return saved;
  } catch { /* ignore storage errors */ }
  return { frequent: [], hidden: [] };
}

export default function AccountPicker({
  label = 'Cuenta',
  accounts,
  value,
  onChange,
  disabled = false,
}: {
  label?: string;
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [preferences, setPreferences] = useState<Preferences>({ frequent: [], hidden: [] });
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
    const list = showAll ? accounts : accounts.filter(a => !hidden.has(a.id) || a.id === value);
    return [...list].sort((a, b) => {
      const fa = freqRank.get(a.id), fb = freqRank.get(b.id);
      if (fa !== undefined && fb !== undefined) return fa - fb;
      if (fa !== undefined) return -1;
      if (fb !== undefined) return 1;
      const aCash = /efectivo pesos/i.test(a.name) ? 0 : a.currency === 'ARS' ? 1 : 2;
      const bCash = /efectivo pesos/i.test(b.name) ? 0 : b.currency === 'ARS' ? 1 : 2;
      if (aCash !== bCash) return aCash - bCash;
      return a.name.localeCompare(b.name, 'es');
    });
  }, [accounts, preferences, showAll, value]);

  const rows = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return ordered;
    return ordered.filter(a => {
      const hay = normalize(`${a.name} ${a.currency}`);
      return words.every(w => hay.includes(w));
    });
  }, [ordered, query]);

  const selected = accounts.find(a => a.id === value);
  const hiddenCount = accounts.filter(a => preferences.hidden.includes(a.id) && a.id !== value).length;

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      setPreferences(readPreferences());
      setQuery('');
      setShowAll(false);
      setOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    } else {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-0">
      <span className="mb-1 block text-xs font-semibold text-slate-700">{label}</span>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Seleccionar ${label.toLocaleLowerCase()}`}
        onClick={toggleOpen}
        className={`${fieldClass} flex items-center justify-between gap-2 text-left disabled:opacity-60`}
      >
        <span className="min-w-0 truncate">{selected ? `${selected.name} · ${selected.currency}` : 'Seleccionar cuenta'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div role="listbox" aria-label={label} className="absolute left-0 right-0 top-full z-[120] mt-1 min-w-[240px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {accounts.length > 7 && (
            <div className="relative mb-1.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchRef}
                aria-label="Buscar cuenta"
                placeholder="Buscar cuenta…"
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
          )}
          <div className="max-h-56 overflow-y-auto overscroll-contain space-y-0.5">
            {rows.map(a => (
              <button
                key={a.id}
                type="button"
                role="option"
                aria-selected={value === a.id}
                onClick={() => { onChange(a.id); setOpen(false); }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium ${value === a.id ? 'bg-brand-50 text-brand-800 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                <span className="min-w-0 truncate">{a.name}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400">
                  {a.currency}
                  {value === a.id && <Check className="h-3.5 w-3.5 text-brand-600" />}
                </span>
              </button>
            ))}
            {!rows.length && <p className="px-2.5 py-3 text-xs text-slate-500">Sin cuentas para esta búsqueda.</p>}
          </div>
          {hiddenCount > 0 && !showAll && (
            <button type="button" onClick={() => setShowAll(true)} className="mt-1 w-full border-t border-slate-100 px-2.5 pt-1.5 pb-1 text-left text-[11px] font-medium text-brand-700 hover:underline">
              Mostrar {hiddenCount} oculta{hiddenCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
