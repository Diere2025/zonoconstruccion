"use client";

import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

interface Props {
  id?: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  clearOnSearch?: boolean;
  disabled?:boolean;
  hideLabel?:boolean;
  portal?: boolean;
}

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").trim();
const MAX_VISIBLE_OPTIONS = 80;

/** Search selects an existing record; typed text cannot be submitted as a record id. */
export default function SearchableSelect({ id, label, value, options, onChange, required = false, placeholder = "Seleccionar…", clearOnSearch = true,disabled=false,hideLabel=false,portal=false }: Props) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const listId = `${inputId}-options`;
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuPointerDown = useRef(false);
  const [menuPosition, setMenuPosition] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = useMemo(() => options.find(option => option.value === value), [options, value]);
  const indexed = useMemo(() => options.map(option => ({ option, norm: normalize(option.label) })), [options]);
  const filtered = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return options;
    const matches: { value: string; label: string }[] = [];
    for (const item of indexed) {
      if (words.every(word => item.norm.includes(word))) matches.push(item.option);
    }
    return matches;
  }, [indexed, options, query]);
  const visible = useMemo(() => (filtered.length > MAX_VISIBLE_OPTIONS ? filtered.slice(0, MAX_VISIBLE_OPTIONS) : filtered), [filtered]);
  const highlightedIndex = Math.min(activeIndex, visible.length - 1);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      menuPointerDown.current = !!menuRef.current?.contains(event.target as Node);
      if (!menuPointerDown.current && !containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const release = () => { menuPointerDown.current = false; };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
    };
  }, [open]);
  useEffect(() => {
    inputRef.current?.setCustomValidity(!disabled && required && !selected ? "Seleccioná una opción de la lista." : "");
  }, [required, selected,disabled]);
  useEffect(() => {
    if (open && highlightedIndex >= 0) document.getElementById(`${listId}-${highlightedIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex, listId]);

  // A portaled menu escapes table overflow while staying attached to its input.
  useLayoutEffect(() => {
    if (!portal || !open || disabled) return;
    const reposition = () => {
      const input = inputRef.current;
      if (!input) return;
      const rect = input.getBoundingClientRect();
      const gap = 4, margin = 8;
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const upwards = below < 192 && above > below;
      const width = Math.min(rect.width, window.innerWidth - margin * 2);
      setMenuPosition({
        left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)),
        width,
        maxHeight: Math.max(0, Math.min(192, upwards ? above : below)),
        ...(upwards ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      });
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      reposition();
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [portal, open, disabled]);

  const choose = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  };
  const showOptions = () => { setOpen(true); setQuery(""); setActiveIndex(0); };

  const menu = <div ref={menuRef} id={listId} role="listbox" aria-label={label} style={portal ? menuPosition ?? undefined : undefined} className={`${portal ? "fixed z-[1000]" : "absolute left-0 right-0 top-full z-30 mt-1 max-h-48"} overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-xl`}>
        {visible.length ? <>
          {visible.map((option, index) => <button
            key={option.value} id={`${listId}-${index}`} type="button" role="option" tabIndex={-1}
            aria-selected={option.value === value} onMouseDown={event => event.preventDefault()} onClick={() => choose(option.value)}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${index === highlightedIndex ? "bg-brand-50 text-brand-800" : "text-slate-700 hover:bg-slate-50"}`}
          ><span className="min-w-0 break-words">{option.label}</span>{option.value === value && <Check className="h-4 w-4 shrink-0 text-brand-600" />}</button>)}
          {filtered.length > visible.length && <p className="px-3 py-1.5 text-[11px] text-slate-400">Mostrando {visible.length} de {filtered.length} · escribí para filtrar</p>}
        </> : <p className="px-3 py-3 text-xs text-slate-500">No se encontraron opciones.</p>}
      </div>;

  return (
    <div ref={containerRef} className="relative min-w-0">
      {!hideLabel && <label htmlFor={inputId} className="mb-1 block text-xs font-semibold text-slate-500">{label}{required && <span className="text-slate-400"> *</span>}</label>}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef} id={inputId} disabled={disabled} aria-label={hideLabel?label:undefined} role="combobox" aria-autocomplete="list" aria-expanded={!disabled && open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && highlightedIndex >= 0 ? `${listId}-${highlightedIndex}` : undefined}
          autoComplete="off" aria-required={required} required={required && !selected}
          placeholder={open ? "Escribí para filtrar…" : placeholder}
          value={open ? query : selected?.label || ""}
          onFocus={showOptions}
          onBlur={event => {
            // Native scrollbar presses can blur the input with no relatedTarget.
            // Keep the menu mounted throughout the drag; outside clicks still close it.
            if (!event.relatedTarget || menuPointerDown.current || menuRef.current?.contains(event.relatedTarget as Node)) return;
            setOpen(false);
          }}
          onChange={event => {
            setQuery(event.target.value); setActiveIndex(0); setOpen(true);
            if (value && clearOnSearch) onChange("");
          }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) showOptions();
              else setActiveIndex(index => Math.max(0, Math.min(visible.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
            } else if (event.key === "Enter" && open) {
              event.preventDefault();
              if (visible[highlightedIndex]) choose(visible[highlightedIndex].value);
            } else if (event.key === "Escape") {
              event.preventDefault(); event.stopPropagation(); setOpen(false);
            }
          }}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-16 text-sm font-medium text-slate-800 outline-none placeholder:text-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/10"
        />
        {value && <button type="button" disabled={disabled} aria-label={`Limpiar ${label.toLocaleLowerCase("es")}`} onMouseDown={event => event.preventDefault()} onClick={() => choose("")} className="absolute right-8 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>}
        <button type="button" disabled={disabled} aria-label={`${open ? "Cerrar" : "Mostrar"} ${label.toLocaleLowerCase("es")}`} onMouseDown={event => event.preventDefault()} onClick={() => { if (open) setOpen(false); else { inputRef.current?.focus(); showOptions(); } }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"><ChevronDown className="h-4 w-4" /></button>
      </div>
      {!disabled && open && (portal ? menuPosition && createPortal(menu, document.body) : menu)}
    </div>
  );
}
