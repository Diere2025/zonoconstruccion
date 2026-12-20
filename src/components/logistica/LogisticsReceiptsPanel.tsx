"use client";

import React from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import QRCode from 'qrcode';
import { LogisticsPrintOrder } from '@/lib/logisticsPrintOrders';
import { optimizeTwoUpOrder } from '@/lib/logisticsReceiptPagination';

export type PerPage = 1 | 2;

export interface ReceiptSheet {
  layout: 'single' | 'double';
  orders: LogisticsPrintOrder[];
}

function money(value: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

function displayDate(value: string): string {
  if (!value) return 'Sin fecha';
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return value;
}

export function buildReceiptSheets(orders: LogisticsPrintOrder[], perPage: PerPage): ReceiptSheet[] {
  if (perPage === 1) return orders.map(order => ({ layout: 'single', orders: [order] }));

  const orderedForPrinting = optimizeTwoUpOrder(orders, order => order.items.length > 10);
  const result: ReceiptSheet[] = [];
  let pending: LogisticsPrintOrder | null = null;
  for (const order of orderedForPrinting) {
    // Un comprobante unificado extenso conserva toda la hoja para no cortar productos.
    if (order.items.length > 10) {
      if (pending) result.push({ layout: 'double', orders: [pending] });
      pending = null;
      result.push({ layout: 'single', orders: [order] });
      continue;
    }
    if (pending) {
      result.push({ layout: 'double', orders: [pending, order] });
      pending = null;
    } else {
      pending = order;
    }
  }
  if (pending) result.push({ layout: 'double', orders: [pending] });
  return result;
}

function WhatsAppQr({ phone }: { phone: string }) {
  const qr = QRCode.create(`https://wa.me/${phone}`, { errorCorrectionLevel: 'M' });
  const quietZone = 4;
  const viewSize = qr.modules.size + quietZone * 2;
  let path = '';
  for (let row = 0; row < qr.modules.size; row++) {
    for (let column = 0; column < qr.modules.size; column++) {
      if (qr.modules.get(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }

  return (
    <svg className="receipt-whatsapp-qr-code" viewBox={`0 0 ${viewSize} ${viewSize}`} aria-label="QR de WhatsApp">
      <rect width={viewSize} height={viewSize} fill="#fff" />
      <path d={path} transform={`translate(${quietZone} ${quietZone})`} fill="#000" />
    </svg>
  );
}

function Receipt({ order, compact }: { order: LogisticsPrintOrder; compact: boolean }) {
  const isAquafort = order.commercialBrand === 'aquafort';
  const companyPhone = isAquafort ? '+54 9 11 6474-3375' : '+54 9 11 5769-4181';
  const whatsappPhone = isAquafort ? '5491164743375' : '5491157694181';
  const discount = order.items.filter(item => item.unitPrice < 0 || /descuento|bonificaci/i.test(item.name));
  const regularItems = order.items.filter(item => !discount.includes(item));
  const items = [...regularItems, ...discount];
  const phone = [order.phonePrimary, order.phoneSecondary].filter(Boolean).join(' / ');
  const isVatTransfer = /transferencia[\s\S]*iva\s*21|iva\s*21[\s\S]*transferencia/i.test(order.paymentMethod);

  return (
    <article className={`logistics-receipt ${compact ? 'is-compact' : 'is-full'}`}>
      <Image
        className={`receipt-watermark ${isAquafort ? 'receipt-watermark-aquafort' : 'receipt-watermark-zono'}`}
        src={isAquafort ? '/aquafort-watermark.png' : '/zono-watermark.png'}
        alt=""
        width={isAquafort ? 2163 : 512}
        height={isAquafort ? 727 : 512}
        unoptimized
        loading="eager"
        aria-hidden="true"
      />
      <header className="receipt-header">
        <div className="receipt-brand-block">
          <div className="receipt-company">{isAquafort ? 'AQUAFORT' : 'ZONO CONSTRUCCIÓN'}</div>
          <div className="receipt-company-detail">
            {isAquafort ? 'Soluciones para el agua' : 'Construcción y hogar'} · Quilmes 4541, Paso del Rey
          </div>
          <div className="receipt-company-contact">WhatsApp: {companyPhone}</div>
        </div>
        <div className="receipt-whatsapp-qr">
          <WhatsAppQr phone={whatsappPhone} />
          <span>WhatsApp</span>
        </div>
        <div className="receipt-number">
          <strong>COMPROBANTE DE PEDIDO</strong>
          <span>N.º {order.legacyCode}</span>
          <small>Entrega: {displayDate(order.deliveryDate)}</small>
        </div>
      </header>

      <section className="receipt-meta">
        <div><b>Cliente:</b> {order.customerName || 'Consumidor final'}</div>
        <div><b>Vendedor:</b> {order.sellerName || 'Sin especificar'}</div>
        <div><b>Domicilio:</b> {[order.address, order.locality].filter(Boolean).join(' · ') || 'A coordinar'}</div>
        <div><b>Contacto:</b> {phone || 'Sin especificar'}</div>
      </section>

      <table className="receipt-items">
        <thead>
          <tr>
            <th className="qty">Cant.</th>
            <th>Detalle</th>
            <th className="amount">P. unitario</th>
            <th className="amount">Importe</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const isDiscount = item.unitPrice < 0 || /descuento|bonificaci/i.test(item.name);
            return (
              <tr key={`${item.name}-${index}`} className={isDiscount ? 'discount-row' : ''}>
                <td className="qty">{item.quantity}</td>
                <td>{item.name}</td>
                <td className="amount">{money(item.unitPrice)}</td>
                <td className="amount">{money(item.quantity * item.unitPrice)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="receipt-bottom">
        <div className="receipt-payment">
          <div><b>Forma de pago:</b> {order.paymentMethod || 'No especificada'}</div>
          {isVatTransfer && order.surcharge > 0 && (
            <div className="receipt-vat-notice">
              <b>IVA (21%):</b> {money(order.surcharge)}
            </div>
          )}
          <div><b>Estado:</b> {order.paymentStatus || 'No abonado'}</div>
        </div>
        <div className="receipt-totals">
          <div><span>Productos</span><b>{money(order.productsSubtotal)}</b></div>
          {order.surcharge !== 0 && (
            <div className={isVatTransfer ? 'vat-surcharge-row' : ''}>
              <span>{isVatTransfer ? 'IVA (21%)' : 'Recargo'}</span>
              <b>+ {money(order.surcharge)}</b>
            </div>
          )}
          {order.freightCost !== 0 && <div><span>Servicio de transporte</span><b>{money(order.freightCost)}</b></div>}
          <div className="grand-total"><span>Total</span><b>{money(order.orderTotal)}</b></div>
          {order.paidAmount > 0 && <div><span>Abonado</span><b>-{money(order.paidAmount)}</b></div>}
          <div className="balance"><span>Saldo</span><b>{money(order.pendingBalance)}</b></div>
        </div>
      </section>

      <footer className="receipt-signatures">
        <span>Control de productos</span>
        <span>Firma y aclaración del cliente</span>
      </footer>
    </article>
  );
}

export function PrintableReceipts({ sheets }: { sheets: ReceiptSheet[] }) {
  if (typeof document === 'undefined') return null;
  const content = (
    <div id="print-logistics-receipts-root">
      {sheets.map((sheet, index) => (
        <section key={`${sheet.orders.map(order => order.id).join('-')}-${index}`}
          className={`logistics-receipt-sheet ${sheet.layout === 'double' ? 'two-up' : 'one-up'}`}
        >
          {sheet.orders.map(order => (
            <Receipt key={order.id} order={order} compact={sheet.layout === 'double'} />
          ))}
        </section>
      ))}
    </div>
  );
  return createPortal(content, document.body);
}
