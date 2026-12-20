"use client";

import React from 'react';
import { createPortal } from 'react-dom';
import {
  formatLegalRemittanceNumber,
  LogisticsRemittance
} from '@/lib/logisticsRemittances';

function dateParts(value: string): [string, string, string] {
  if (!value) return ['', '', ''];
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return [iso[3], iso[2], iso[1]];
  const local = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (local) return [local[1].padStart(2, '0'), local[2].padStart(2, '0'), local[3]];
  return [value, '', ''];
}

function buildSheets(remittances: LogisticsRemittance[]): LogisticsRemittance[][] {
  const sheets: LogisticsRemittance[][] = [];
  for (let index = 0; index < remittances.length; index += 2) {
    sheets.push(remittances.slice(index, index + 2));
  }
  return sheets;
}

function LegalRemittance({ remittance }: { remittance: LogisticsRemittance }) {
  const domicile = [remittance.address, remittance.locality].filter(Boolean).join(' - ');
  const customer = remittance.orderCode
    ? `${remittance.customerName} (${remittance.orderCode})`
    : remittance.customerName;
  const [day, month, year] = dateParts(remittance.deliveryDate);

  return (
    <article className="legal-remittance">
      <img className="legal-remittance-template" src="/remito-zono-cai.png" alt="" />
      <div className="legal-remittance-number">{formatLegalRemittanceNumber(remittance.remittanceNumber)}</div>
      <div className="legal-remittance-date">
        <svg className="legal-remittance-date-cleaner" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
          <rect width="100" height="20" fill="white" />
        </svg>
        <div className="legal-remittance-date-fields">
          <span>{day}</span><b>/</b><span>{month}</span><b>/</b><span className="year">{year}</span>
        </div>
      </div>
      <div className="legal-remittance-customer">{customer}</div>
      <div className="legal-remittance-address">{domicile}</div>
      <div className="legal-remittance-items">
        {remittance.items.slice(0, 10).map((item, index) => (
          <div className="legal-remittance-item" key={`${item.name}-${index}`}>
            <span>{item.quantity}</span>
            <span>{item.name}</span>
          </div>
        ))}
      </div>
    </article>
  );
}

export function PrintableRemittances({ remittances }: { remittances: LogisticsRemittance[] }) {
  if (typeof document === 'undefined') return null;
  const sheets = buildSheets(remittances);
  const content = (
    <div id="print-legal-remittances-root">
      {sheets.map((sheet, index) => (
        <section className="legal-remittance-sheet" key={`${sheet.map(item => item.id).join('-')}-${index}`}>
          {sheet.map(remittance => <LegalRemittance key={remittance.id} remittance={remittance} />)}
        </section>
      ))}
    </div>
  );
  return createPortal(content, document.body);
}
