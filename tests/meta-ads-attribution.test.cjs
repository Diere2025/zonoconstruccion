const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTsModule(relPath) {
  const abs = path.resolve(__dirname, '..', relPath);
  const src = fs.readFileSync(abs, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', transpiled.outputText);
  fn(require, mod, mod.exports);
  return mod.exports;
}

const attr = loadTsModule('src/lib/metaAdsAttribution.ts');

test('parseChatTicketLink distinguishes zticket, whaticket, none and other', () => {
  assert.deepEqual(
    attr.parseChatTicketLink('https://zticket.zono.com.ar/tickets/abc-123-def?foo=1'),
    { provider: 'zticket', zticketId: 'abc-123-def' }
  );
  assert.deepEqual(
    attr.parseChatTicketLink('https://app.whaticket.com/tickets/99999'),
    { provider: 'whaticket', zticketId: null }
  );
  assert.deepEqual(attr.parseChatTicketLink(''), { provider: 'none', zticketId: null });
  assert.deepEqual(attr.parseChatTicketLink('https://example.com/chat/1'), { provider: 'other', zticketId: null });
});

test('selectLastTouchAdReferral picks the latest ad before the order and tracks first touch', () => {
  const messages = [
    {
      id: 'm1',
      createdAt: '2026-12-22T05:00:00.000Z',
      adReferral: { sourceId: '111', title: 'Tanque 500L' },
    },
    {
      id: 'm2',
      createdAt: '2026-12-26T13:49:00.000Z',
      adReferral: { sourceId: '222', title: 'Cisterna 500L' },
    },
    {
      id: 'm3',
      createdAt: '2026-12-29T08:40:00.000Z',
      adReferral: { sourceId: '333', title: 'Tanque 1000L' },
    },
    {
      id: 'm4',
      // Ad clicked AFTER the order should NOT be attributed to this order
      createdAt: '2027-01-02T10:00:00.000Z',
      adReferral: { sourceId: '444', title: 'Escalera' },
    },
  ];

  const selected = attr.selectLastTouchAdReferral(messages, {
    orderCreatedAt: '2026-12-31T15:00:00.000Z',
    orderDate: '2026-12-31',
  });

  assert.ok(selected);
  assert.equal(selected.adId, '333');
  assert.equal(selected.adTitle, 'Tanque 1000L');
  assert.equal(selected.firstAdId, '111');
  assert.equal(selected.touchpointsCount, 3);
});

test('selectLastTouchAdReferral captures afternoon ad clicks when ERP order created_at is synthetic noon (15:00Z)', () => {
  const messages = [
    {
      id: 'm1',
      createdAt: '2026-12-31T19:26:42.866Z', // 16:26 AR afternoon on same order_date
      adReferral: { sourceId: '52613811449944', title: 'Kit Anti-Cortes' },
    },
  ];
  const selected = attr.selectLastTouchAdReferral(messages, {
    orderCreatedAt: '2026-12-31T15:00:00.000Z',
    orderDate: '2026-12-31',
  });
  assert.ok(selected);
  assert.equal(selected.adId, '52613811449944');
});

test('selectLastTouchAdReferral does NOT re-attribute an old ad from before a prior order', () => {
  const messages = [
    {
      id: 'm1',
      createdAt: '2026-12-10T10:00:00.000Z',
      adReferral: { sourceId: '111', title: 'Ad de la primera compra' },
    },
  ];

  // Customer bought on 2026-12-10 and now buys again on 2026-12-28 without clicking a new ad
  const repeatDirect = attr.selectLastTouchAdReferral(messages, {
    orderCreatedAt: '2026-12-28T15:00:00.000Z',
    orderDate: '2026-12-28',
    lastPriorOrderAt: '2026-12-10T14:00:00.000Z',
    lastPriorOrderDate: '2026-12-10',
  });
  assert.equal(repeatDirect, null);

  // If the customer DOES click a remarketing ad after the prior order, attribute it!
  const repeatViaAd = attr.selectLastTouchAdReferral(
    [
      ...messages,
      {
        id: 'm2',
        createdAt: '2026-12-28T11:00:00.000Z',
        adReferral: { sourceId: '222', title: 'Remarketing Ad' },
      },
    ],
    {
      orderCreatedAt: '2026-12-28T15:00:00.000Z',
      orderDate: '2026-12-28',
      lastPriorOrderAt: '2026-12-10T14:00:00.000Z',
      lastPriorOrderDate: '2026-12-10',
    }
  );
  assert.ok(repeatViaAd);
  assert.equal(repeatViaAd.adId, '222');
  assert.equal(repeatViaAd.touchpointsCount, 1);
});

test('buildConversionReport separates Meta new, Meta repeat, repeat direct, organic and untraceable accurately', () => {
  const baseOrder = {
    created_at: '2026-12-31T15:00:00.000Z',
    order_date: '2026-12-31',
    status: 'Entregado',
    channel: 'vendedor_externo',
    client_id: 'c1',
    customer_name: 'Cliente',
    seller_name: 'Jazmin',
    order_medium_name: 'Whaticket',
    last_prior_order_date: null,
    last_prior_order_at: null,
    zticket_id: 't1',
    zticket_numeric_id: 100,
    zticket_line_name: '6073',
    ad_source_url: null,
    first_ad_id: null,
    first_ad_clicked_at: null,
    touchpoints_count: 1,
    adset_id: 'as1',
    adset_name: 'Adset 1',
    account_id: 'act_1',
    account_name: '1-ZONO',
    ticket_tags: [],
    last_error: null,
    synced_at: '2026-12-31T16:00:00.000Z',
  };

  const orders = [
    // 1. Meta Ad · Cliente Nuevo
    {
      ...baseOrder,
      order_id: 'o1',
      legacy_code: 'JS1',
      total_amount: 200000,
      whaticket_link: 'https://zticket.zono.com.ar/tickets/t1',
      advertising_source_name: 'Meta - Tanques Aquafort',
      prior_orders_count: 0,
      link_provider: 'zticket',
      attribution_status: 'ad_attributed',
      ad_id: 'ad1',
      ad_name: 'Ad Tanque 500',
      ad_title: '500L Beige',
      ad_clicked_at: '2026-12-30T15:00:00.000Z',
      campaign_id: 'camp1',
      campaign_name: 'Tanques Aquafort 500L',
    },
    // 2. Meta Ad · Cliente Recurrente (Recompra vía anuncio)
    {
      ...baseOrder,
      order_id: 'o2',
      legacy_code: 'JS2',
      total_amount: 300000,
      whaticket_link: 'https://zticket.zono.com.ar/tickets/t2',
      advertising_source_name: 'Meta - Tanques Aquafort',
      prior_orders_count: 2,
      link_provider: 'zticket',
      attribution_status: 'ad_attributed',
      ad_id: 'ad1',
      ad_name: 'Ad Tanque 500',
      ad_title: '500L Beige',
      ad_clicked_at: '2026-12-31T03:00:00.000Z',
      campaign_id: 'camp1',
      campaign_name: 'Tanques Aquafort 500L',
    },
    // 3. Compra por ser Cliente (Directo, pero mal marcado como Meta en ERP!)
    {
      ...baseOrder,
      order_id: 'o3',
      legacy_code: 'JS3',
      total_amount: 150000,
      whaticket_link: 'https://zticket.zono.com.ar/tickets/t3',
      advertising_source_name: 'Meta - Látex Zono',
      prior_orders_count: 17,
      link_provider: 'zticket',
      attribution_status: 'no_ad_referral',
      ad_id: null,
      ad_name: null,
      ad_title: null,
      ad_clicked_at: null,
      campaign_id: null,
      campaign_name: null,
      account_name: null,
    },
    // 4. Orgánico Web
    {
      ...baseOrder,
      order_id: 'o4',
      legacy_code: 'WEB1',
      channel: 'web_organica',
      total_amount: 100000,
      whaticket_link: null,
      advertising_source_name: 'Sin origen',
      prior_orders_count: 0,
      link_provider: 'none',
      attribution_status: null,
      ad_id: null,
      ad_name: null,
      ad_title: null,
      ad_clicked_at: null,
      campaign_id: null,
      campaign_name: null,
      account_name: null,
    },
    // 5. Sin trazabilidad (ZTicket pendiente de sync)
    {
      ...baseOrder,
      order_id: 'o5',
      legacy_code: 'JS5',
      total_amount: 50000,
      whaticket_link: 'https://zticket.zono.com.ar/tickets/t5',
      advertising_source_name: 'Meta - Escaleras',
      prior_orders_count: 0,
      link_provider: null,
      attribution_status: null,
      ad_id: null,
      ad_name: null,
      ad_title: null,
      ad_clicked_at: null,
      campaign_id: null,
      campaign_name: null,
      account_name: null,
      synced_at: null,
    },
  ];

  const metaRows = [
    {
      date_ar: '2026-12-31',
      account_name: '1-ZONO',
      currency: 'ARS',
      campaign_id: 'camp1',
      campaign_name: 'Tanques Aquafort 500L',
      messages: 20,
      spend_ars: 50000,
      fee_ars: 2500,
      spend_usd: 0,
      impressions: 5000,
      reach: 4000,
    },
  ];

  const report = attr.buildConversionReport({
    orders,
    metaRows,
    dateFrom: '2026-12-31',
    dateTo: '2026-12-31',
    deliveredOnly: false,
  });

  assert.equal(report.summary.totalOrders, 5);
  assert.equal(report.summary.metaAttributedOrders, 2);
  assert.equal(report.summary.metaAdNewOrders, 1);
  assert.equal(report.summary.metaAdRepeatOrders, 1);
  assert.equal(report.summary.repeatDirectOrders, 1);
  assert.equal(report.summary.organicDirectOrders, 1);
  assert.equal(report.summary.untraceableOrders, 1);
  assert.equal(report.summary.pendingSyncOrders, 1);
  assert.equal(report.summary.manualMetaActuallyRepeatDirect, 1);
  assert.equal(report.summary.overallConversionRatePct, 10); // 2 / 20 = 10%
  assert.equal(report.summary.newClientConversionRatePct, 5); // 1 / 20 = 5%
  assert.equal(report.summary.blendedCpaArs, 26250); // 52500 / 2
  assert.equal(report.summary.attributedRoas, 9.52); // 500000 / 52500

  assert.equal(report.campaigns.length, 1);
  assert.equal(report.campaigns[0].ads.length, 1);
  assert.equal(report.campaigns[0].ads[0].totalOrders, 2);
  assert.equal(report.campaigns[0].ads[0].newOrders, 1);
  assert.equal(report.campaigns[0].ads[0].repeatAdOrders, 1);
  assert.equal(report.campaigns[0].daily.length, 1);
  assert.equal(report.campaigns[0].daily[0].conversionRatePct, 10);
});

test('computeConversionTrend detects rising, falling, flat and insufficient daily conversion trends', () => {
  const rising = attr.computeConversionTrend([
    { isoDate: '2026-12-23', messages: 50, orders: 2 }, // 4%
    { isoDate: '2026-12-24', messages: 50, orders: 2 }, // 4%
    { isoDate: '2026-12-25', messages: 50, orders: 3 }, // 6%
    { isoDate: '2026-12-26', messages: 50, orders: 5 }, // 10%
    { isoDate: '2026-12-27', messages: 50, orders: 5 }, // 10%
    { isoDate: '2026-12-28', messages: 50, orders: 5 }, // 10%
  ]);
  assert.equal(rising.direction, 'up');
  assert.equal(rising.previousConvPct, 4.7);
  assert.equal(rising.recentConvPct, 10);
  assert.equal(rising.deltaPctPoints, 5.3);

  const falling = attr.computeConversionTrend([
    { isoDate: '2026-12-23', messages: 40, orders: 4 },
    { isoDate: '2026-12-24', messages: 40, orders: 4 },
    { isoDate: '2026-12-25', messages: 40, orders: 1 },
    { isoDate: '2026-12-26', messages: 40, orders: 1 },
  ]);
  assert.equal(falling.direction, 'down');
  assert.equal(falling.deltaPctPoints, -7.5);

  const tiny = attr.computeConversionTrend([
    { isoDate: '2026-12-23', messages: 3, orders: 1 },
    { isoDate: '2026-12-24', messages: 2, orders: 0 },
  ]);
  assert.equal(tiny.direction, 'insufficient');
});
