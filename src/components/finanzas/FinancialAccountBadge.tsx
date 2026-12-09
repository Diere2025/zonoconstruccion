import type { CSSProperties } from 'react';
import {financialAccountLabel} from '@/lib/financialAccountLabels';

type AccountTone = {
  light: [string, string, string];
  dark: [string, string, string];
};

const tones: Record<string, AccountTone> = {
  'MP1': { light: ['#9d174d', '#fdf2f8', '#fbcfe8'], dark: ['#f9a8d4', 'rgba(236, 72, 153, 0.14)', 'rgba(244, 114, 182, 0.28)'] },
  'MP2': { light: ['#3730a3', '#eef2ff', '#c7d2fe'], dark: ['#a5b4fc', 'rgba(99, 102, 241, 0.15)', 'rgba(129, 140, 248, 0.28)'] },
  'MP3': { light: ['#075985', '#f0f9ff', '#bae6fd'], dark: ['#7dd3fc', 'rgba(14, 165, 233, 0.14)', 'rgba(56, 189, 248, 0.28)'] },
  'MP4': { light: ['#5b21b6', '#f5f3ff', '#ddd6fe'], dark: ['#c4b5fd', 'rgba(139, 92, 246, 0.15)', 'rgba(167, 139, 250, 0.28)'] },
  'MP5': { light: ['#92400e', '#fffbeb', '#fde68a'], dark: ['#fcd34d', 'rgba(245, 158, 11, 0.14)', 'rgba(251, 191, 36, 0.28)'] },
  'MP3 Reserva Diego': { light: ['#155e75', '#ecfeff', '#a5f3fc'], dark: ['#67e8f9', 'rgba(6, 182, 212, 0.14)', 'rgba(34, 211, 238, 0.28)'] },
  'MP4 Reserva Diego': { light: ['#6b21a8', '#faf5ff', '#e9d5ff'], dark: ['#d8b4fe', 'rgba(168, 85, 247, 0.15)', 'rgba(192, 132, 252, 0.28)'] },
  'Efectivo Pesos': { light: ['#166534', '#f0fdf4', '#bbf7d0'], dark: ['#86efac', 'rgba(34, 197, 94, 0.13)', 'rgba(74, 222, 128, 0.26)'] },
  'Efectivo Dólares': { light: ['#334155', '#f1f5f9', '#cbd5e1'], dark: ['#cbd5e1', 'rgba(148, 163, 184, 0.13)', 'rgba(148, 163, 184, 0.26)'] },
  'Galicia': { light: ['#065f46', '#ecfdf5', '#a7f3d0'], dark: ['#6ee7b7', 'rgba(16, 185, 129, 0.13)', 'rgba(52, 211, 153, 0.26)'] },
  'Galicia.Mas': { light: ['#115e59', '#f0fdfa', '#99f6e4'], dark: ['#5eead4', 'rgba(20, 184, 166, 0.13)', 'rgba(45, 212, 191, 0.26)'] },
  'Santander': { light: ['#991b1b', '#fef2f2', '#fecaca'], dark: ['#fca5a5', 'rgba(239, 68, 68, 0.14)', 'rgba(248, 113, 113, 0.28)'] },
  'ICBC': { light: ['#9a3412', '#fff7ed', '#fed7aa'], dark: ['#fdba74', 'rgba(249, 115, 22, 0.14)', 'rgba(251, 146, 60, 0.28)'] },
  'Visa.Galicia': { light: ['#86198f', '#fdf4ff', '#f5d0fe'], dark: ['#f0abfc', 'rgba(217, 70, 239, 0.14)', 'rgba(232, 121, 249, 0.28)'] },
  'Inversiones': { light: ['#3f6212', '#f7fee7', '#d9f99d'], dark: ['#bef264', 'rgba(132, 204, 22, 0.13)', 'rgba(163, 230, 53, 0.26)'] },
  'Reserva Efectivo (Proveedores)': { light: ['#78350f', '#fef3c7', '#fcd34d'], dark: ['#fcd34d', 'rgba(245, 158, 11, 0.14)', 'rgba(251, 191, 36, 0.28)'] },
  'Reserva Efectivo (Sueldos)': { light: ['#6b21a8', '#faf5ff', '#e9d5ff'], dark: ['#d8b4fe', 'rgba(168, 85, 247, 0.15)', 'rgba(192, 132, 252, 0.28)'] },
};

const palette = Object.values(tones);

function financialAccountTone(name: string | null | undefined): AccountTone {
  const label = financialAccountLabel(name);
  let hash = 0;
  for (const character of label) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return tones[label] || palette[hash % palette.length];
}

export function financialAccountColor(name: string | null | undefined): [string, string, string] {
  return financialAccountTone(name).light;
}

export default function FinancialAccountBadge({ name, className = '' }: { name: string | null | undefined; className?: string }) {
  const label = financialAccountLabel(name);
  const tone = financialAccountTone(name);
  const style = {
    '--fa-fg': tone.light[0],
    '--fa-bg': tone.light[1],
    '--fa-border': tone.light[2],
    '--fa-dark-fg': tone.dark[0],
    '--fa-dark-bg': tone.dark[1],
    '--fa-dark-border': tone.dark[2],
  } as CSSProperties;

  return (
    <span
      className={'financial-account-badge inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-semibold leading-4 ' + className}
      style={style}
      title={label}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {label}
    </span>
  );
}
