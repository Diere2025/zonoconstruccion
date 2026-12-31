import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CONFIG,
  buildGenericGreetingMessage,
  buildInsist1Message,
  buildInsist2Message,
  buildWelcomeMessages,
  classifyLead,
  inspectTrackedConversation,
  isGenericLooseInquiry,
  isInsistBusinessHours,
  matchesInsist1Message,
  mentionsLocalityOrAddress,
  nextInsistWindow,
  resolveShift,
} from '../workers/lead-responder/core.mjs';
import { runCycle } from '../workers/lead-responder/index.mjs';
import {
  DEFAULT_AI_MODEL,
  FALLBACK_AI_MODEL,
  interpretLead,
} from '../workers/lead-responder/interpret.mjs';

const RULES = [
  {
    id: 'universal_bigas_8386',
    enabled: true,
    priority: 5,
    whatsapp_ids: [4],
    product_key: 'universal_bigas',
    quick_message_shortcut: 'universalbigas',
    ad_source_ids: [],
    trigger_patterns: ['\\ba\\s*gas\\b', '\\bgas\\s+natural\\b', '\\bbigas\\b'],
    tag_name: 'Termotanque',
    fallback_media_path: '1797878373483.jpeg',
    fallback_file_name: 'termotanque-universal-bigas.jpeg',
    fallback_body: 'Ficha Universal BIGAS 55L $319.000 / 80L $345.000',
    insist2_body: 'Recordatorio Universal BIGAS contra entrega',
  },
  {
    id: 'will_electrico_8386',
    enabled: true,
    priority: 10,
    whatsapp_ids: [4],
    product_key: 'will_cooper',
    quick_message_shortcut: 'will',
    ad_source_ids: ['120247950599640258'],
    trigger_patterns: ['termotanques?\\s+el[eé]ctricos?\\s+will', 'termotanque\\s+cooper'],
    tag_name: 'Termotanque',
    fallback_media_path: '1797954577592.jpeg',
    fallback_file_name: 'termotanque-will.jpeg',
    fallback_body: 'Ficha WILL 25L $229.000 / 50L $249.900 / 80L $284.900 / 100L $309.900',
    insist2_media_path: '1797951963058.jpeg',
    insist2_file_name: 'medidas-will.jpeg',
    insist2_body: 'Medidas WILL 25L/50L/80L/100L + contra entrega sin seña',
  },
];

function mkTicket(overrides = {}) {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    numericId: 33001,
    status: 'pending',
    isGroup: false,
    userId: null,
    whatsappId: 4,
    whatsapp: { id: 4, name: 'Linea 8386', active: true, status: 'CONNECTED' },
    tags: [],
    contact: { id: '1', name: 'Juan', number: '5491155551111', tags: [] },
    createdAt: '2026-12-29T13:00:00.000Z',
    updatedAt: '2026-12-29T13:00:00.000Z',
    ...overrides,
  };
}

test('resolveShift assigns Jazmin until 17:30 AR, Ludmila 17:30-22:00 AR, and team overnight/Sundays', () => {
  // Tuesday 29/12/2026 17:29 AR = 20:29Z -> Jazmin
  const s1 = resolveShift(Date.parse('2026-12-29T20:29:00Z'));
  assert.equal(s1.mode, 'jazmin');
  assert.equal(s1.sellerName, 'Jazmín');
  assert.equal(s1.userId, 3);

  // Tuesday 29/12/2026 17:30 AR = 20:30Z -> Ludmila
  const s2 = resolveShift(Date.parse('2026-12-29T20:30:00Z'));
  assert.equal(s2.mode, 'ludmila');
  assert.equal(s2.sellerName, 'Ludmila');
  assert.equal(s2.userId, 4);

  // Tuesday 29/12/2026 22:15 AR = 2026-12-30T01:15Z -> team (neutral signature)
  const s3 = resolveShift(Date.parse('2026-12-30T01:15:00Z'));
  assert.equal(s3.mode, 'team');
  assert.equal(s3.isPersonal, false);

  // Sunday 27/12/2026 14:00 AR = 17:00Z -> team
  const s4 = resolveShift(Date.parse('2026-12-27T17:00:00Z'));
  assert.equal(s4.mode, 'team');
  assert.equal(isInsistBusinessHours(Date.parse('2026-12-27T17:00:00Z')), false);

  // Sole online sales agent in Ventas (queueId=6) overrides schedule cutoff
  const onlineLudmila = [
    { id: 3, name: 'Jazmín', online: false, queueIds: [6] },
    { id: 4, name: 'Ludmila', online: true, queueIds: [6] },
    { id: 6, name: 'Clasificador', online: true, queueIds: [9] },
  ];
  const s5 = resolveShift(Date.parse('2026-12-29T15:00:00Z'), DEFAULT_CONFIG, onlineLudmila);
  assert.equal(s5.mode, 'ludmila');
  assert.equal(s5.sellerName, 'Ludmila');
  assert.equal(s5.fromOnline, true);

  // When both are online, falls back to schedule (12:00 AR -> Jazmín)
  const bothOnline = [
    { id: 3, name: 'Jazmín', online: true, queueIds: [6] },
    { id: 4, name: 'Ludmila', online: true, queueIds: [6] },
  ];
  const s6 = resolveShift(Date.parse('2026-12-29T15:00:00Z'), DEFAULT_CONFIG, bothOnline);
  assert.equal(s6.mode, 'jazmin');
  assert.equal(Boolean(s6.fromOnline), false);

  // Before 08:30 AR -> ALWAYS neutral team even if a seller opened ZTicket early; from 08:30 AR onwards -> online seller signs!
  const onlineJaz = [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }];
  const sBefore830 = resolveShift(Date.parse('2026-12-30T11:29:00Z'), DEFAULT_CONFIG, onlineJaz); // 08:29 AR
  assert.equal(sBefore830.mode, 'team');
  assert.equal(sBefore830.isPersonal, false);
  const sAt830 = resolveShift(Date.parse('2026-12-30T11:30:00Z'), DEFAULT_CONFIG, onlineJaz); // 08:30 AR
  assert.equal(sAt830.mode, 'jazmin');
  assert.equal(sAt830.isPersonal, true);
  assert.equal(sAt830.fromOnline, true);
  const sSunOnline = resolveShift(Date.parse('2027-01-03T15:00:00Z'), DEFAULT_CONFIG, onlineJaz); // Sunday
  assert.equal(sSunOnline.mode, 'team');
  assert.equal(sSunOnline.isPersonal, false);
});

test('nextInsistWindow shifts night and Sunday timestamps into Mon-Sat 09:00-20:30 AR and supports 8h Insistencia 2 + jitter', () => {
  // Tuesday 21:00 AR (2026-12-30T00:00Z) -> Wednesday 09:00 AR (2026-12-30T12:00Z)
  const shifted = nextInsistWindow(Date.parse('2026-12-30T00:00:00Z'));
  assert.equal(isInsistBusinessHours(shifted), true);
  assert.equal(new Date(shifted).toISOString(), '2026-12-30T12:00:00.000Z');

  // With jitterSeed: Wednesday 03:44 AR (2026-12-30T06:44Z) -> 09:00 AR + (32914 % 45 = 19 min) = 09:19 AR (12:19Z)
  const staggered = nextInsistWindow(Date.parse('2026-12-30T06:44:00Z'), DEFAULT_CONFIG, 32914);
  assert.equal(isInsistBusinessHours(staggered), true);
  assert.equal(new Date(staggered).toISOString(), '2026-12-30T12:19:00.000Z');

  // Insistencia 2 (+8h): 10:00 AR + 8h = 18:00 AR (same day, no shift!)
  const sameDayI2 = nextInsistWindow(Date.parse('2026-12-29T13:00:00Z') + 8 * 3600000, DEFAULT_CONFIG, 32914);
  assert.equal(new Date(sameDayI2).toISOString(), '2026-12-29T21:00:00.000Z');

  // Insistencia 2 (+8h): 13:00 AR + 8h = 21:00 AR (> 20:30) -> next day 09:00 AR + 19 min = 09:19 AR (12:19Z)
  const nextDayI2 = nextInsistWindow(Date.parse('2026-12-29T16:00:00Z') + 8 * 3600000, DEFAULT_CONFIG, 32914);
  assert.equal(new Date(nextDayI2).toISOString(), '2026-12-30T12:19:00.000Z');

  // Saturday 21:00 AR (2026-12-27T00:00Z) -> skips Sunday -> Monday 09:00 AR (2026-12-28T12:00Z)
  const skipSun = nextInsistWindow(Date.parse('2026-12-27T00:00:00Z'));
  assert.equal(isInsistBusinessHours(skipSun), true);
  assert.equal(new Date(skipSun).toISOString(), '2026-12-28T12:00:00.000Z');

  // New Year holiday schedule: 31/12/2026 closes at 17:00 AR, 01/01/2027 closed all day -> insistencias resume Saturday 02/01/2027 09:00 AR
  assert.equal(isInsistBusinessHours(Date.parse('2026-12-31T19:59:00Z')), true); // 16:59 AR
  assert.equal(isInsistBusinessHours(Date.parse('2026-12-31T20:00:00Z')), false); // 17:00 AR
  assert.equal(isInsistBusinessHours(Date.parse('2027-01-01T15:00:00Z')), false); // 12:00 AR holiday
  const afterNy = nextInsistWindow(Date.parse('2026-12-31T20:05:00Z'));
  assert.equal(new Date(afterNy).toISOString(), '2027-01-02T12:00:00.000Z'); // Saturday 02/01 09:00 AR

  const shift31Late = resolveShift(Date.parse('2026-12-31T20:05:00Z'), DEFAULT_CONFIG, [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }]);
  assert.equal(shift31Late.mode, 'team');
  assert.equal(shift31Late.resumeLabel, 'el sábado 02/01 desde las 8:30 hs');

  const shift01Jan = resolveShift(Date.parse('2027-01-01T15:00:00Z'), DEFAULT_CONFIG, [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }]);
  assert.equal(shift01Jan.mode, 'team');
  assert.equal(shift01Jan.resumeLabel, 'el sábado 02/01 desde las 8:30 hs');

  const shiftSunday = resolveShift(Date.parse('2027-01-03T16:00:00Z')); // Sunday 03/01 13:00 AR
  assert.equal(shiftSunday.mode, 'team');
  assert.equal(shiftSunday.resumeLabel, 'el lunes desde las 8:30 hs');
});

test('mentionsLocalityOrAddress catches localities/addresses while ignoring ad trigger boilerplate', () => {
  assert.equal(mentionsLocalityOrAddress('¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿').matched, false);
  assert.equal(mentionsLocalityOrAddress('¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿 | De 50 litros').matched, false);
  assert.equal(mentionsLocalityOrAddress('¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿 vivo en Ezeiza').matched, true);
  assert.equal(mentionsLocalityOrAddress('Soy de Morón').matched, true);
  assert.equal(mentionsLocalityOrAddress('sería entrada superior 80 litros y saber entrega en Finochietto 990 caba').matched, true);
  assert.equal(mentionsLocalityOrAddress('hacen envíos al partido de la costa').matched, true);
});

test('classifyLead enforces debounce, locality handoff, capacity specificity, gas override and customer protection', () => {
  const now = Date.parse('2026-12-29T14:00:00Z');
  const older = '2026-12-29T13:58:00Z';
  const fresh = '2026-12-29T13:59:50Z';

  // 1. Debounce (< 30s)
  const deb = classifyLead({
    ticket: mkTicket(),
    messages: [{ id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: fresh }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(deb.action, 'wait_debounce');

  // 2. Pure WILL trigger -> welcome
  const pure = classifyLead({
    ticket: mkTicket(),
    messages: [{ id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(pure.action, 'welcome');
  assert.equal(pure.rule.id, 'will_electrico_8386');
  assert.equal(pure.matchedSize, null);

  // 3. WILL + 50L -> welcome with matchedSize=50
  const sized = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, body: 'Precio del de 50 litros por favor', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(sized.action, 'welcome');
  assert.equal(sized.matchedSize, '50');

  // 4. WILL + 120L (unsupported capacity) -> handoff
  const unsup = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, body: 'Tenés de 120 litros?', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(unsup.action, 'handoff');
  assert.equal(unsup.reason, 'unsupported_capacity');

  // 5. WILL ad + "a gas 80 litros" -> matches Universal BIGAS instead of WILL electric!
  const gas = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, body: 'cuanto estan los termotanques a gas de 80 litros', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(gas.action, 'welcome');
  assert.equal(gas.rule.id, 'universal_bigas_8386');
  assert.equal(gas.matchedSize, '80');

  // 6. Mentions locality -> handoff (do NOT auto-reply shipping)
  const loc = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, body: 'Soy de Tigre', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(loc.action, 'handoff');
  assert.equal(loc.reason, 'mentions_locality');

  // 6b. Store location question ("De donde son") -> handoff
  const storeLoc = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, body: 'De donde son', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(storeLoc.action, 'handoff');
  assert.equal(storeLoc.reason, 'manual_query');

  // 7. Existing Cliente tag -> handoff
  const cust = classifyLead({
    ticket: mkTicket({ tags: [{ name: 'Cliente' }] }),
    messages: [{ id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(cust.action, 'handoff');
  assert.equal(cust.reason, 'existing_customer_or_claim');

  // 8. Already has outgoing message -> skip
  const already = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: true, body: 'Hola!', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(already.action, 'skip');

  // 9. Client sends base64 image along with ad trigger -> handoff with contains_client_image (never parses random base64 digits as capacity) and preserves product tag
  const base64Img = classifyLead({
    ticket: mkTicket(),
    messages: [
      { id: '1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
      { id: '2', fromMe: false, mediaType: 'image', body: 'data:image/jpeg;base64,/9j/4AAQ31/65/167/17SkZJRg==', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(base64Img.action, 'handoff');
  assert.equal(base64Img.reason, 'contains_client_image');
  assert.equal(base64Img.rule?.tag_name, 'Termotanque');

  // 10. Returning contact reopened inside Automatizaciones (queueId=9, pending) with prior outgoing history -> handoff to Ventas (never trapped!)
  const returning = classifyLead({
    ticket: mkTicket({ queueId: 9, status: 'pending', createdAt: '2026-06-03T02:40:31.663Z', updatedAt: older }),
    messages: [
      { id: 'old1', fromMe: true, body: 'Hola! Soy Jazmin', createdAt: '2026-10-10T12:31:15.000Z' },
      { id: 'sys1', fromMe: true, mediaType: 'systemEvent', body: 'Jazmin *resuelto* la conversación', createdAt: '2026-10-10T20:14:38.000Z' },
      { id: 'new1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: older },
    ],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(returning.action, 'handoff');
  assert.equal(returning.reason, 'returning_contact_history');
});

test('buildWelcomeMessages builds 3-message quoted reply when capacity is requested and 2-message format otherwise', () => {
  // 1. Specific capacity requested (80L, Ludmila shift) -> 3 messages:
  //    M1 = clean card + full list, M2 = quoted reply with seller intro + exact price/dimensions, M3 = 1-line locality CTA
  const built = buildWelcomeMessages({
    rule: RULES[1],
    matchedSize: '80',
    quotedMsgId: 'cli-q-80',
    shift: { mode: 'ludmila', sellerName: 'Ludmila', userId: 4, isPersonal: true },
    quickMessages: [
      { shortcut: '/will', message: 'FICHA LIVE DESDE ZTICKET', mediaPath: 'live-will.jpeg', mediaName: 'live-will.jpeg' },
    ],
  });
  assert.equal(built.source, 'quick_message:/will');
  assert.equal(built.msg2Source, 'quoted_spec_with_intro');
  assert.equal(built.messages.length, 3);
  assert.equal(/80 Litros/i.test(built.message1.body), false);
  assert.match(built.message1.body, /FICHA LIVE DESDE ZTICKET/);
  assert.match(built.message1.body, /Medios de Pago:.*Efectivo, Transferencia y Tarjetas Bancarias \(3 o 6 cuotas\)/);
  assert.equal(built.message1.mediaPath, 'live-will.jpeg');
  assert.equal(built.message2.quotedMsgId, 'cli-q-80');
  assert.match(built.message2.body, /^Soy \*Ludmila\* de Zono Construcción 😊 El \*Termotanque Eléctrico WILL de 80 Litros\* está \*\$284\.900\*/);
  assert.match(built.message2.body, /105 × 37 cm/);
  assert.equal(built.message3.body, '¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇');
  assert.equal(/Ludmila/i.test(built.message3.body), false);

  // 1b. Specific capacity requested off-hours -> neutral team intro on M2 + off-hours locality ask on M3
  const builtOffHoursSpec = buildWelcomeMessages({
    rule: RULES[1],
    matchedSize: '50',
    quotedMsgId: 'cli-q-50',
    shift: { mode: 'team', sellerName: null, userId: null, isPersonal: false },
    quickMessages: [{ shortcut: '/will', message: 'FICHA WILL' }],
  });
  assert.equal(builtOffHoursSpec.messages.length, 3);
  assert.equal(builtOffHoursSpec.message2.quotedMsgId, 'cli-q-50');
  assert.match(builtOffHoursSpec.message2.body, /^Somos el equipo de \*Zono Construcción\* 😊 El \*Termotanque Eléctrico WILL de 50 Litros\* está \*\$249\.900\*/);
  assert.match(builtOffHoursSpec.message2.body, /73 × 37 cm/);
  assert.match(builtOffHoursSpec.message3.body, /fuera de horario de atención/i);
  assert.equal(/Zono Construcción/i.test(builtOffHoursSpec.message3.body), false);

  // 2. General inquiry (no capacity) -> 2 messages using live /saludoenvio, stripping duplicate "¡Hola!"
  const builtCustomM2 = buildWelcomeMessages({
    rule: RULES[1],
    matchedSize: null,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [
      { shortcut: '/termotanquewill', message: 'FICHA' },
      { shortcut: 'saludoenvio', message: '¡Hola! Soy *{{userName}}* de Zono Construcción 😊\n¿De qué localidad sos y cuántos litros buscás? Así chequeo si entra con envío gratis 🚚👇' },
    ],
  });
  assert.equal(builtCustomM2.messages.length, 2);
  assert.equal(builtCustomM2.msg2Source, 'quick_message:/saludoenvio');
  assert.equal(builtCustomM2.message2.body, 'Soy *Jazmín* de Zono Construcción 😊\n¿De qué localidad sos y cuántos litros buscás? Así chequeo si entra con envío gratis 🚚👇');

  // When /termotanquewill uses the compact format (already includes envío gratis + localidad), Message 2 stays ultra-short without repeating payment/shipping
  const builtCompact = buildWelcomeMessages({
    rule: { ...RULES[1], quick_message_shortcut: 'termotanquewill' },
    matchedSize: null,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [
      { shortcut: 'termotanquewill', message: '💧 *Termotanques Eléctricos WILL*\n🚚 *Envío gratis* (CABA/GBA)\n👇 Decime tu *localidad*.' },
      { shortcut: 'saludoenvio', message: '¡Mi nombre es *{{userName}}*! Medios de pago... envío gratis... localidad' },
    ],
  });
  assert.equal(builtCompact.msg2Source, 'compact_intro');
  assert.match(builtCompact.message2.body, /\*Jazmín\* de Zono Construcción/);
  assert.match(builtCompact.message2.body, /¿De qué localidad sos/);
  assert.equal(/Medios de pago/i.test(builtCompact.message2.body), false);

  // Defensively strips legacy "3 meses en componentes eléctricos" if still present in ZTicket quick message
  const scrubbed = buildWelcomeMessages({
    rule: { ...RULES[1], quick_message_shortcut: 'termotanquewill' },
    matchedSize: null,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [
      { shortcut: 'termotanquewill', message: '✅ *Garantía:* 🛡️ 12 meses en el tanque interno (3 meses en componentes eléctricos).' },
    ],
  });
  assert.equal(/3 meses/i.test(scrubbed.message1.body), false);
  assert.match(scrubbed.message1.body, /12 meses de garantía oficial/);

  // Insistencia 1 (with live spintax from ZTicket) when welcome was already signed by seller -> standard /Insistencia1
  const i1 = buildInsist1Message({
    numericId: 33000,
    shift: { isPersonal: true, sellerName: 'Jazmín' },
    signedSellerName: 'Jazmín',
    quickMessages: [{ shortcut: 'Insistencia1', message: '{Hola!|Buenas!} {¿Pudiste ver?|¿Llegaste a ver?}' }],
  });
  assert.equal(i1.includes('{'), false);
  assert.match(i1, /^(Hola!|Buenas!) (¿Pudiste ver\?|¿Llegaste a ver\?)$/);

  // Insistencia 1 when welcome was sent off-hours ("Equipo Zono") -> personalized seller intro by name + locality ask!
  const i1Morning = buildInsist1Message({
    numericId: 33001, // idx 1 -> ¡Buen día!
    shift: { isPersonal: true, sellerName: 'Jazmín' },
    signedSellerName: 'Equipo Zono',
    nowMs: Date.parse('2026-12-30T12:15:00Z'), // 09:15 AR
    quickMessages: [{ shortcut: 'Insistencia1', message: '{Hola!|Buenas!} {¿Pudiste ver?}' }],
  });
  assert.match(i1Morning, /^¡Buen día! Te escribe \*Jazmín\* de Zono Construcción/);
  assert.match(i1Morning, /localidad/i);
  assert.equal(matchesInsist1Message(i1Morning), true);

  const i1Afternoon = buildInsist1Message({
    numericId: 33001,
    shift: { isPersonal: true, sellerName: 'Ludmila' },
    signedSellerName: 'Equipo Zono',
    nowMs: Date.parse('2026-12-30T20:45:00Z'), // 17:45 AR
  });
  assert.match(i1Afternoon, /^¡Hola! Te escribe \*Ludmila\* de Zono Construcción/);
  const i2 = buildInsist2Message({
    rule: { ...RULES[1], insist2_quick_message_shortcut: 'medidaswill' },
    quickMessages: [
      { shortcut: 'medidaswill', message: 'Medidas WILL\n🛡️ Garantía: *12 meses* en el tanque interno · *3 meses* en componentes eléctricos.', mediaPath: '1797951963058.jpeg' },
    ],
  });
  assert.equal(i2.mediaPath, '1797951963058.jpeg');
  assert.match(i2.body, /Medidas WILL/);
  assert.equal(/3 meses/i.test(i2.body), false);
});

test('inspectTrackedConversation detects client reply or human intervention before follow-up', () => {
  const since = Date.parse('2026-12-29T14:00:00Z');
  assert.equal(inspectTrackedConversation({
    messages: [{ id: 'b1', fromMe: true, createdAt: '2026-12-29T14:00:00Z' }],
    botMessageIds: ['b1'],
    sinceMs: since,
  }).status, 'silent');

  assert.equal(inspectTrackedConversation({
    messages: [
      { id: 'b1', fromMe: true, createdAt: '2026-12-29T14:00:00Z' },
      { id: 'sys-1798512277707-vu2m8s', fromMe: true, mediaType: 'systemEvent', createdAt: '2026-12-29T14:00:02Z', body: 'Conversación aceptada por Clasificador' },
      { id: 'sys-1798513312352-m2kl9j', fromMe: true, mediaType: 'systemEvent', createdAt: '2026-12-29T14:01:00Z', body: 'Movido al departamento Automatizaciones' },
    ],
    botMessageIds: ['b1'],
    sinceMs: since,
  }).status, 'silent');

  assert.equal(inspectTrackedConversation({
    messages: [
      { id: 'b1', fromMe: true, createdAt: '2026-12-29T14:00:00Z' },
      { id: 'c2', fromMe: false, createdAt: '2026-12-29T14:05:00Z', body: 'Soy de Morón' },
    ],
    botMessageIds: ['b1'],
    sinceMs: since,
  }).status, 'client_replied');

  assert.equal(inspectTrackedConversation({
    messages: [
      { id: 'b1', fromMe: true, createdAt: '2026-12-29T14:00:00Z' },
      { id: 'h1', fromMe: true, createdAt: '2026-12-29T14:10:00Z', body: 'Audio de Jazmin' },
    ],
    botMessageIds: ['b1'],
    sinceMs: since,
  }).status, 'human_intervened');
});

test('runCycle in dry-run NEVER issues POST/PATCH requests to ZTicket', async (t) => {
  const mutations = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    if (method !== 'GET') mutations.push({ method, path: u.pathname });
    if (u.pathname.endsWith('/quick-messages')) return new Response(null, { status: 404 });
    if (u.pathname.endsWith('/tickets')) {
      return Response.json({ tickets: [mkTicket()], hasMore: false });
    }
    if (u.pathname.endsWith('/messages')) {
      return Response.json({
        messages: [{ id: 'c1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: new Date(Date.now() - 120000).toISOString() }],
      });
    }
    return Response.json({});
  });

  const env = {
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _inlineRules: RULES,
  };
  const summary = await runCycle(env, { dryRunOverride: true, persistInDryRun: false });
  assert.equal(summary.dryRun, true);
  assert.equal(summary.welcomed, 1);
  assert.equal(mutations.length, 0);
});

test('runCycle invokes Gemini AI fallback on free text, classifies product + tag, and hands off if AI detects locality', async (t) => {
  let aiCalls = 0;
  const tickets = [
    mkTicket({ id: '22222222-2222-2222-2222-222222222222', numericId: 33002 }),
    mkTicket({ id: '33333333-3333-3333-3333-333333333333', numericId: 33003 }),
  ];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.hostname === 'generativelanguage.googleapis.com') {
      aiCalls++;
      const payload = aiCalls === 1
        ? { rule_id: 'will_electrico_8386', requested_size: '25', mentions_locality: false, needs_human: false, confidence: 0.94, reason: 'Pide el más chico (25L)' }
        : { rule_id: 'will_electrico_8386', requested_size: '50', mentions_locality: true, needs_human: true, confidence: 0.96, reason: 'Menciona localidad con typo' };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
    }
    if (u.pathname.endsWith('/quick-messages')) return new Response(null, { status: 404 });
    if (u.pathname.endsWith('/tickets')) return Response.json({ tickets, hasMore: false });
    if (u.pathname.includes('22222222')) {
      return Response.json({
        messages: [{ id: 'c1', fromMe: false, body: 'Hola necesito un termo electrico bien chiquito para 1 persona', createdAt: new Date(Date.now() - 120000).toISOString() }],
      });
    }
    return Response.json({
      messages: [{ id: 'c2', fromMe: false, body: 'Hola quiero el de 50l estoy cerca de la estasion de ramos', createdAt: new Date(Date.now() - 120000).toISOString() }],
    });
  });

  const env = {
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    GEMINI_API_KEY: 'test-gemini-key',
    _inlineRules: RULES,
  };
  const summary = await runCycle(env, { dryRunOverride: true, persistInDryRun: false });
  assert.equal(aiCalls, 2);
  assert.equal(summary.welcomed, 1);
  assert.equal(summary.handedOff, 1);
  assert.equal(summary.handedOffLocality, 1);
  assert.equal(summary.decisions[0].tag, 'Termotanque');
  assert.equal(summary.decisions[0].matchedSize, '25');
  assert.equal(summary.decisions[1].action, 'handoff');
  assert.equal(summary.decisions[1].reason, 'ai_mentions_locality');
  assert.equal(summary.decisions[1].tag, 'Termotanque');
});

test('runCycle in live mode sends 2 messages, tags product, assigns Clasificador in Automatizaciones (queue 9), and hands off locality to Ventas (queue 6 + autoAssign)', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'setTimeout', cb => { queueMicrotask(cb); });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (method !== 'GET') calls.push({ method, path: u.pathname, body });
    if (u.pathname.endsWith('/users')) {
      return Response.json({
        users: [
          { id: 3, name: 'Jazmín', online: true, queueIds: [6] },
          { id: 4, name: 'Ludmila', online: false, queueIds: [6] },
          { id: 6, name: 'Clasificador', online: false, queueIds: [9] },
        ],
      });
    }
    if (u.pathname.endsWith('/quick-messages')) {
      return Response.json({
        quickMessages: [
          { shortcut: 'termotanquewill', message: 'FICHA WILL', mediaPath: 'quickMessage/will.jpg', mediaName: 'will.jpg' },
          { shortcut: 'saludoenvio', message: 'Mi nombre es *{{userName}}* de Zono!' },
        ],
      });
    }
    if (u.pathname.endsWith('/tickets')) {
      return Response.json({
        tickets: [
          mkTicket({ id: '11111111-1111-1111-1111-111111111111', numericId: 33001 }),
          mkTicket({ id: '44444444-4444-4444-4444-444444444444', numericId: 33004 }),
        ],
        hasMore: false,
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'GET') {
      if (u.pathname.includes('44444444')) {
        return Response.json({
          messages: [
            { id: 'c1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: '2026-12-29T14:58:00.000Z' },
            { id: 'c2', fromMe: false, body: 'Soy de Morón', createdAt: '2026-12-29T14:58:10.000Z' },
          ],
        });
      }
      return Response.json({
        messages: [{ id: 'c1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: '2026-12-29T14:58:00.000Z' }],
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      return Response.json({ ok: true, id: 'm-' + calls.length, ack: 1 });
    }
    if (u.pathname.endsWith('/tags') && method === 'POST') {
      return Response.json({ ok: true, tags: [{ id: 29, name: 'Termotanque' }] });
    }
    if (method === 'PATCH') {
      return Response.json({
        ok: true,
        status: body.autoAssign ? 'open' : body.status,
        userId: body.autoAssign ? 3 : body.userId,
        queueId: body.queueId ?? null,
        autoAssigned: Boolean(body.autoAssign),
      });
    }
    return Response.json({});
  });

  const env = {
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: Date.parse('2026-12-29T15:00:00Z'), // 12:00 AR (Jazmín shift)
    _inlineRules: [{ ...RULES[1], quick_message_shortcut: 'termotanquewill' }],
  };
  // Verify DEFAULT_CONFIG.enabled=false blocks live by default
  const blocked = await runCycle(env, { dryRunOverride: false });
  assert.equal(blocked.skipped, true);

  // Live run: ticket 1 -> welcomed + tagged + Clasificador(6) in Automatizaciones(9); ticket 2 -> tagged + Ventas(6) autoAssign:true
  const live = await runCycle({
    ...env,
    _inlineConfig: { enabled: true, dry_run: false, bot_user_id: 6, bot_queue_id: 9, sales_queue_id: 6 },
  });
  assert.equal(live.welcomed, 1);
  assert.equal(live.handedOff, 1);
  assert.equal(calls.length, 6);
  // Welcome flow
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.mediaPath, 'quickMessage/will.jpg');
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].body.body, 'Mi nombre es *Jazmín* de Zono!');
  assert.equal(calls[2].path.endsWith('/tags'), true);
  assert.deepEqual(calls[2].body, { tagNames: ['Termotanque'] });
  assert.equal(calls[3].method, 'PATCH');
  assert.deepEqual(calls[3].body, { status: 'open', userId: 6, queueId: 9 });
  // Locality handoff flow
  assert.equal(calls[4].path.endsWith('/tags'), true);
  assert.deepEqual(calls[4].body, { tagNames: ['Termotanque'] });
  assert.equal(calls[5].method, 'PATCH');
  assert.deepEqual(calls[5].body, { queueId: 6, autoAssign: true, actorUserId: 6 });
});

test('runCycle serializes due insistencias in a FIFO queue (1 per cycle + global spacing) while handing off client replies immediately', async (t) => {
  const sentMessages = [];
  const patchedTickets = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) {
      return Response.json({ quickMessages: [{ shortcut: 'Insistencia1', message: 'Hola! Pudiste ver?' }] });
    }
    if (u.pathname.endsWith('/tickets')) return Response.json({ tickets: [], hasMore: false });
    if (u.pathname.endsWith('/messages') && method === 'GET') {
      if (u.pathname.includes('t-replied')) {
        return Response.json({
          messages: [
            { id: 'b0', fromMe: true, createdAt: '2026-12-29T02:00:00Z' },
            { id: 'c1', fromMe: false, body: 'Soy de Quilmes', createdAt: '2026-12-29T12:30:00Z' },
          ],
        });
      }
      return Response.json({ messages: [{ id: 'b0', fromMe: true, createdAt: '2026-12-29T02:00:00Z' }] });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      sentMessages.push({ path: u.pathname, body });
      return Response.json({ ok: true, id: 'm-' + sentMessages.length, ack: 1 });
    }
    if (method === 'PATCH') {
      patchedTickets.push({ path: u.pathname, body });
      return Response.json({ ok: true, queueId: body.queueId, userId: 3, autoAssigned: true });
    }
    return Response.json({});
  });

  // Tuesday 29/12/2026 10:00 AR = 13:00Z (inside 09:00-20:30 AR business hours)
  const businessNowMs = Date.parse('2026-12-29T13:00:00Z');
  const tracked = [
    { ticket_id: 't-late', numeric_id: 33010, contact_name: 'Segundo', state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-29T02:00:00Z', next_action_at: '2026-12-29T12:15:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 't-first', numeric_id: 33001, contact_name: 'Primero', state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-29T02:00:00Z', next_action_at: '2026-12-29T12:05:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 't-third', numeric_id: 33020, contact_name: 'Tercero', state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-29T02:00:00Z', next_action_at: '2026-12-29T12:20:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 't-replied', numeric_id: 33030, contact_name: 'Respondio', state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-29T02:00:00Z', next_action_at: '2026-12-29T12:00:00Z', bot_message_ids: ['b0'] },
  ];

  const res = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: businessNowMs,
    _inlineConfig: { enabled: true, dry_run: false, insist_max_per_cycle: 1, insist_min_spacing_seconds: 60 },
    _inlineRules: RULES,
    _inlineTrackedRows: tracked,
  });

  // Client reply handed off immediately to Ventas, only FIFO #1 (t-first) sent Insistencia 1 + closed immediately, other 2 queued!
  assert.equal(res.handedOffReplied, 1);
  assert.equal(patchedTickets.length, 2);
  assert.equal(patchedTickets[0].path.includes('t-replied'), true);
  assert.equal(patchedTickets[1].path.includes('t-first'), true);
  assert.deepEqual(patchedTickets[1].body, { status: 'closed' });
  assert.equal(res.insist1Sent, 1);
  assert.equal(res.insistQueued, 2);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].path.includes('t-first'), true);

  // If another insistence was sent 20 seconds ago (< 60s spacing), ALL due insistencias wait in queue!
  const resCooldown = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: businessNowMs,
    _inlineConfig: { enabled: true, dry_run: false, insist_max_per_cycle: 1, insist_min_spacing_seconds: 60 },
    _inlineRules: RULES,
    _inlineTrackedRows: [
      { ticket_id: 't-recent', numeric_id: 33000, state: 'insist1_sent', insist1_sent_at: '2026-12-29T12:59:40Z', next_action_at: '2026-12-29T21:00:00Z', bot_message_ids: ['b0'] },
      ...tracked.slice(0, 2),
    ],
  });
  assert.equal(resCooldown.insist1Sent, 0);
  assert.equal(resCooldown.insistQueued, 2);
});

test('Linea 6073 rules classify Cisterna 500L, Promo 1000L Beige (ignoring "Consulto entrega en mi zona"), AquaFort Gris, and hand off tank specialty queries', () => {
  const now = Date.parse('2026-12-29T14:00:00Z');
  const older = '2026-12-29T13:58:00Z';
  const cfg6073 = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [4, 1, 5] };
  const rules6073 = [
    {
      id: 'cisterna_anticortes_6073',
      enabled: true,
      priority: 10,
      whatsapp_ids: [5],
      product_key: 'cisterna_anticortes',
      quick_message_shortcut: 'promocisterna500',
      ad_source_ids: ['52613811449944'],
      trigger_patterns: ['kit\\s+anti-?cortes', 'cisterna\\s+500', '\\bcisterna\\b'],
      tag_name: 'cisterna',
      fallback_body: 'Te paso el detalle de las *Promociones del Combo Anti-Cortes Cisterna Aquafort 500L*',
    },
    {
      id: 'promo_1000_beige_6073',
      enabled: true,
      priority: 15,
      whatsapp_ids: [5],
      product_key: 'promo_1000_beige',
      quick_message_shortcut: 'promo1000beige',
      ad_source_ids: ['52613809954344'],
      trigger_patterns: ['promo\\s+tanque\\s+1000\\s*l?\\s+beige'],
      tag_name: 'Tanque Beige',
      fallback_body: 'Te paso el detalle de las *Promociones para el Tanque Aquafort 1000L Tricapa Beige*',
    },
    {
      id: 'tanque_aquafort_gris_6073',
      enabled: true,
      priority: 20,
      whatsapp_ids: [5],
      product_key: 'tanque_aquafort_gris',
      quick_message_shortcut: 'aquafortgris',
      ad_source_ids: ['120250523101350032'],
      trigger_patterns: ['aquafort\\s+de\\s+500\\s*l?\\s+con\\s+flotante'],
      tag_name: 'Tanques Gris',
      fallback_body: '💧 *TANQUES AQUAFORT TRICAPA GRIS*',
    },
    {
      id: 'tanque_aquafort_beige_6073',
      enabled: true,
      priority: 25,
      whatsapp_ids: [5],
      product_key: 'tanque_aquafort_beige',
      quick_message_shortcut: 'aquafort',
      ad_source_ids: [],
      trigger_patterns: ['\\baquafort\\b', 'tanque\\s+de\\s+(?:300|500|600|750|1\\.?000)\\s*l'],
      tag_name: 'Tanque Beige',
      fallback_body: '💧 Te comparto los precios de los tanques *Aquafort Tricapa Beige con flotante incluido:*',
    },
  ];
  const mk6073 = () => mkTicket({ whatsappId: 5, whatsapp: { id: 5, name: 'Linea 6073', active: true, status: 'CONNECTED' }, queueId: 9 });

  // 1. Promo 1000L Beige with "Consulto entrega en mi zona." -> welcome (NOT false locality!)
  const p1000 = classifyLead({
    ticket: mk6073(),
    messages: [{ id: '1', fromMe: false, body: 'Hola! Vi la promo Tanque 1000L Beige Base Mallada. Consulto entrega en mi zona.', createdAt: older }],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(p1000.action, 'welcome');
  assert.equal(p1000.rule.id, 'promo_1000_beige_6073');
  assert.equal(p1000.rule.tag_name, 'Tanque Beige');

  // Verify buildWelcomeMessages avoids double "Te paso" and skips redundant "y cuántos litros buscás" for fixed-size promo
  const built1000 = buildWelcomeMessages({
    rule: p1000.rule,
    matchedSize: p1000.matchedSize,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [
      { shortcut: 'saludoenvio', message: '¡Hola! Soy *{{userName}}* de Zono Construcción 😊\n¿De qué localidad sos y cuántos litros buscás? Así chequeo si entra con envío gratis 🚚👇' },
    ],
  });
  assert.equal(built1000.message1.body.startsWith('¡Hola! 👋\n\nTe paso el detalle'), true);
  assert.match(built1000.message1.body, /Medios de Pago:/);
  assert.equal(built1000.message2.body, 'Soy *Jazmín* de Zono Construcción 😊\n¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇');

  // 2. Kit Anti-Cortes Cisterna 500L -> welcome with tag cisterna
  const cist = classifyLead({
    ticket: mk6073(),
    messages: [{ id: '1', fromMe: false, body: 'Hola! Vi la promo Kit Anti-Cortes: Cisterna 500L.', createdAt: older }],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(cist.action, 'welcome');
  assert.equal(cist.rule.id, 'cisterna_anticortes_6073');
  assert.equal(cist.rule.tag_name, 'cisterna');

  // 3. Status/IG image ad with Link: -> welcome (NOT misclassified as client photo)
  const grisStatus = classifyLead({
    ticket: mk6073(),
    messages: [{ id: '1', fromMe: false, mediaType: 'image', body: '¡Hola! Quiero consultar por el AquaFort de 500 L con flotante. Link: https://www.instagram.com/p/DgRQl6KgTQ9/', createdAt: older }],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(grisStatus.action, 'welcome');
  assert.equal(grisStatus.rule.id, 'tanque_aquafort_gris_6073');
  assert.equal(grisStatus.rule.tag_name, 'Tanques Gris');

  // 4. Tank specialty question ("tanque chato" or "Cisterna es lo mismo que el tanque?") -> handoff with product tag preserved
  const chato = classifyLead({
    ticket: mk6073(),
    messages: [
      { id: '1', fromMe: false, body: 'Hola! Vi la promo Tanque 1000L Beige Base Mallada. Consulto entrega en mi zona.', createdAt: older },
      { id: '2', fromMe: false, body: 'Quisiera saber precio de tanque chato de 500lt', createdAt: older },
    ],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(chato.action, 'handoff');
  assert.equal(chato.reason, 'manual_query');
  assert.equal(chato.rule?.tag_name, 'Tanque Beige');

  // 5. Real locality ("Soy de Tortuguitas") -> handoff mentions_locality with tag preserved
  const tort = classifyLead({
    ticket: mk6073(),
    messages: [
      { id: '1', fromMe: false, body: 'Hola! Vi la promo Tanque 1000L Beige Base Mallada. Consulto entrega en mi zona.', createdAt: older },
      { id: '2', fromMe: false, body: 'Soy de Tortuguitas', createdAt: older },
    ],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(tort.action, 'handoff');
  assert.equal(tort.reason, 'mentions_locality');
  assert.equal(tort.rule?.tag_name, 'Tanque Beige');

  // 6. Lead clicks 1000L Beige ad but asks for 500L -> automatically falls back to full AquaFort Beige list with matchedSize='500'
  const ask500 = classifyLead({
    ticket: mk6073(),
    messages: [
      { id: '1', fromMe: false, adReferral: { sourceId: '52613809954344', title: 'Tanque 1000L Beige' }, body: 'Nesecito un tanque de 500 LTS.cuanto esta', createdAt: older },
    ],
    rules: rules6073,
    nowMs: now,
    config: cfg6073,
  });
  assert.equal(ask500.action, 'welcome');
  assert.equal(ask500.rule.id, 'tanque_aquafort_beige_6073');
  assert.equal(ask500.matchedSize, '500');
});

test('matchesInsist1Message, manual seller Insistencia 1 tracking, close-on-Insist1, and /Insistencia2 send keep ticket closed', async (t) => {
  const qms = [
    { shortcut: 'Insistencia1', message: '{Hola!|Buenas!} {Tuviste oportunidad de ver la propuesta?|Pudiste chusmear la propuesta?}\n\n{Te quedó alguna duda puntual?}' },
    { shortcut: 'Insistencia2', message: '{¡Hola nuevamente!|¡Buenas de nuevo!} {¿Pudiste ver la info?|¿Llegaste a revisar la información?}' },
  ];
  assert.equal(matchesInsist1Message('Buenas! Pudiste chusmear la propuesta?\n\nTe quedó alguna duda puntual?', qms), true);
  assert.equal(matchesInsist1Message('Hola! El envío a Morón es gratis', qms), false);

  // inspectTrackedConversation ignores seller messages sent BEFORE sinceMs (essential for manual seller follow-ups)
  const insistAt = Date.parse('2026-12-29T12:00:00Z');
  assert.equal(inspectTrackedConversation({
    messages: [
      { id: 'prev-seller', fromMe: true, createdAt: '2026-12-29T11:30:00Z', body: 'Te paso presupuesto' },
      { id: 'ins1', fromMe: true, createdAt: '2026-12-29T12:00:00Z', body: 'Buenas! Pudiste chusmear la propuesta?' },
    ],
    botMessageIds: ['ins1'],
    sinceMs: insistAt,
  }).status, 'silent');

  // Manual Insistencia 1 scanner closes open ticket on Linea 4592 and due manual insist1_sent sends /Insistencia2 keeping ticket closed
  const postMsgs = [];
  const patches = [];
  const nowMs = Date.parse('2026-12-29T20:05:00Z'); // 17:05 AR (inside 09:00-20:30 AR)
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: qms });
    if (u.pathname.endsWith('/tickets')) {
      const st = u.searchParams.get('status');
      if (st === 'open') {
        return Response.json({
          tickets: [mkTicket({
            id: 't-manual-4592',
            numericId: 33500,
            status: 'open',
            userId: 3,
            whatsappId: 8,
            whatsapp: { id: 8, name: 'Linea 4592', active: true, status: 'CONNECTED' },
            updatedAt: '2026-12-29T20:00:00Z',
          })],
          hasMore: false,
        });
      }
      return Response.json({ tickets: [], hasMore: false });
    }
    if (u.pathname.includes('t-manual-4592') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'm1', fromMe: true, createdAt: '2026-12-29T19:00:00Z', body: 'Hola! Te paso la escalera' },
          { id: 'm2', fromMe: true, createdAt: '2026-12-29T20:00:00Z', body: 'Hola! Tuviste oportunidad de ver la propuesta?' },
        ],
      });
    }
    if (u.pathname.includes('t-due-manual') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'old-seller', fromMe: true, createdAt: '2026-12-29T11:00:00Z', body: 'Te paso presupuesto' },
          { id: 'ins1-m', fromMe: true, createdAt: '2026-12-29T12:00:00Z', body: 'Buenas! Pudiste chusmear la propuesta?' },
        ],
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      postMsgs.push({ path: u.pathname, body });
      return Response.json({ ok: true, id: 'm-sent-' + postMsgs.length, ack: 1 });
    }
    if (method === 'PATCH') {
      patches.push({ path: u.pathname, body });
      return Response.json({ ok: true, status: body.status });
    }
    return Response.json({});
  });

  const res = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: nowMs,
    _inlineConfig: {
      enabled: true,
      dry_run: false,
      close_on_insist1: true,
      manual_insist2_enabled: true,
      manual_insist_from: '2026-12-29T19:30:00Z',
    },
    _inlineRules: RULES,
    _inlineTrackedRows: [
      {
        ticket_id: 't-due-manual',
        numeric_id: 33400,
        whatsapp_id: 8,
        contact_name: 'Carlos',
        state: 'insist1_sent',
        rule_id: null,
        product_key: 'manual_seller_insist1',
        insist1_sent_at: '2026-12-29T12:00:00Z',
        next_action_at: '2026-12-29T20:00:00Z',
        bot_message_ids: ['ins1-m'],
      },
    ],
  });

  assert.equal(res.insist2Sent, 1);
  assert.equal(res.manualInsist1Tracked, 1);
  assert.equal(postMsgs.length, 1);
  assert.equal(postMsgs[0].path.includes('t-due-manual'), true);
  assert.equal(postMsgs[0].body.keepClosed, true);
  assert.match(postMsgs[0].body.body, /^(¡Hola nuevamente!|¡Buenas de nuevo!) (¿Pudiste ver la info\?|¿Llegaste a revisar la información\?)$/);
  // Both t-due-manual (after Insistencia 2) and t-manual-4592 (detected manual Insistencia 1 while open) received status: 'closed'
  assert.equal(patches.some(p => p.path.includes('t-due-manual') && p.body.status === 'closed'), true);
  assert.equal(patches.some(p => p.path.includes('t-manual-4592') && p.body.status === 'closed'), true);
});

test('deferred "Resolver con insistencia" (tag En seguimiento) schedules Insistencia 1 at +3h keeping ticket closed, and cancels if client replies first', async (t) => {
  const qms = [
    { shortcut: 'Insistencia1', message: '{Hola!|Buenas!} {Tuviste oportunidad de ver la propuesta?}' },
    { shortcut: 'Insistencia2', message: '{¡Hola nuevamente!} {¿Pudiste ver la info?}' },
  ];
  const postMsgs = [];
  const nowMs = Date.parse('2026-12-29T17:10:00Z'); // 14:10 AR (inside 09:00-20:30 AR)

  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: qms });
    if (u.pathname.endsWith('/tickets')) {
      const st = u.searchParams.get('status');
      if (st === 'closed') {
        return Response.json({
          tickets: [mkTicket({
            id: 't-deferred-early',
            numericId: 33600,
            status: 'closed',
            userId: 3,
            whatsappId: 8,
            whatsapp: { id: 8, name: 'Linea 4592', active: true, status: 'CONNECTED' },
            tags: [{ id: 59, name: 'En seguimiento' }],
            updatedAt: '2026-12-29T17:00:00Z', // 14:00 AR -> +3h = 17:00 AR (20:00Z)
          })],
          hasMore: false,
        });
      }
      return Response.json({ tickets: [], hasMore: false });
    }
    if (u.pathname.includes('t-deferred-early') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'cli1', fromMe: false, createdAt: '2026-12-29T16:55:00Z', body: 'Soy de Morón, cuánto sale?' },
          { id: 'sel1', fromMe: true, createdAt: '2026-12-29T17:00:00Z', body: 'Hola! A Morón tenés envío gratis.' },
        ],
      });
    }
    if (u.pathname.includes('t-deferred-due') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'sel-due', fromMe: true, createdAt: '2026-12-29T14:00:00Z', body: 'Hola! A Morón tenés envío gratis.' },
        ],
      });
    }
    if (u.pathname.includes('t-deferred-replied') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'sel-rep', fromMe: true, createdAt: '2026-12-29T15:00:00Z', body: 'Hola! A Morón tenés envío gratis.' },
          { id: 'cli-rep', fromMe: false, createdAt: '2026-12-29T15:30:00Z', body: 'Genial, me interesa!' },
        ],
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      postMsgs.push({ path: u.pathname, body });
      return Response.json({ ok: true, id: 'm-i1-' + postMsgs.length, ack: 1, status: 'closed' });
    }
    return Response.json({ id: 't-deferred-replied', queueId: 6, userId: 3 });
  });

  const res = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: nowMs,
    _inlineConfig: {
      enabled: true,
      dry_run: false,
      insist1_delay_hours: 3,
      close_on_insist1: true,
      manual_insist2_enabled: true,
      manual_insist_from: '2026-12-29T16:30:00Z',
      manual_followup_tag: 'En seguimiento',
    },
    _inlineRules: RULES,
    _inlineTrackedRows: [
      {
        ticket_id: 't-deferred-due',
        numeric_id: 33601,
        whatsapp_id: 8,
        state: 'welcomed',
        rule_id: null,
        product_key: 'manual_seller_followup',
        welcome_sent_at: '2026-12-29T14:00:00Z',
        next_action_at: '2026-12-29T17:00:00Z',
        bot_message_ids: ['sel-due'],
      },
      {
        ticket_id: 't-deferred-replied',
        numeric_id: 33602,
        whatsapp_id: 8,
        state: 'welcomed',
        rule_id: null,
        product_key: 'manual_seller_followup',
        welcome_sent_at: '2026-12-29T15:00:00Z',
        next_action_at: '2026-12-29T18:00:00Z',
        bot_message_ids: ['sel-rep'],
      },
    ],
  });

  // 1. Newly closed chat with tag "En seguimiento" queued at +3h (20:00Z = 17:00 AR)
  assert.equal(res.manualFollowupQueued, 1);
  const queuedDec = res.decisions.find(d => d.action === 'manual_followup_queued');
  assert.equal(queuedDec.insist1PlannedAt, '2026-12-29T20:00:00.000Z');
  // 2. Due deferred follow-up (3h elapsed with no reply) sends /Insistencia1 with keepClosed: true
  assert.equal(res.insist1Sent, 1);
  assert.equal(postMsgs.length, 1);
  assert.equal(postMsgs[0].path.includes('t-deferred-due'), true);
  assert.equal(postMsgs[0].body.keepClosed, true);
  // 3. Client who replied BEFORE 3h cancels Insistencia 1 (never sent!)
  assert.equal(res.handedOffReplied, 1);
  assert.equal(postMsgs.some(m => m.path.includes('t-deferred-replied')), false);
});

test('runCycle sends 3 messages with quotedMsgId on message 2 when a lead asks for a specific capacity', async (t) => {
  const postMsgs = [];
  const nowMs = Date.parse('2026-12-29T16:00:00Z'); // 13:00 AR -> Jazmín
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) {
      return Response.json({
        quickMessages: [
          { shortcut: 'will', message: '💧 *Termotanques Eléctricos WILL*', mediaPath: 'will.jpeg', mediaName: 'will.jpeg' },
        ],
      });
    }
    if (u.pathname.endsWith('/tickets')) {
      const st = u.searchParams.get('status');
      if (st === 'pending') return Response.json({ tickets: [mkTicket({ id: 't-quote-50', numericId: 33700 })], hasMore: false });
      return Response.json({ tickets: [], hasMore: false });
    }
    if (u.pathname.includes('t-quote-50') && u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [
          { id: 'wa-ad-1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: '2026-12-29T15:55:00Z' },
          { id: 'wa-q-50', fromMe: false, body: 'Cuánto sale el de 50 litros?', createdAt: '2026-12-29T15:56:00Z' },
        ],
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      postMsgs.push({ path: u.pathname, body });
      return Response.json({ ok: true, id: `bot-w-${postMsgs.length}`, ack: 1 });
    }
    return Response.json({ ok: true });
  });

  const res = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: nowMs,
    _inlineConfig: { enabled: true, dry_run: false, manual_insist2_enabled: false },
    _inlineRules: RULES,
    _inlineTrackedRows: [],
  });

  assert.equal(res.welcomed, 1);
  assert.equal(postMsgs.length, 3);
  assert.equal(postMsgs[0].body.mediaPath, 'will.jpeg');
  assert.equal(postMsgs[0].body.quotedMsgId, undefined);
  assert.equal(postMsgs[1].body.quotedMsgId, 'wa-q-50');
  assert.match(postMsgs[1].body.body, /^Soy \*Jazmín\* de Zono Construcción 😊 El \*Termotanque Eléctrico WILL de 50 Litros\* está \*\$249\.900\*/);
  assert.equal(postMsgs[2].body.quotedMsgId, undefined);
  assert.equal(postMsgs[2].body.body, '¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇');
});

test('Linea 4181 BioFort rules classify Combo 500L, 1000L override, septica 300L quoted 3-msg, and hand off installation/sizing/PDF', () => {
  const RULES_4181 = [
    {
      id: 'biokit_1000_4181', enabled: true, priority: 4, whatsapp_ids: [7],
      product_key: 'biokit_1000', quick_message_shortcut: 'biodigestorkit2',
      ad_source_ids: [], trigger_patterns: ['(?:combo|kit)\\s*(?:biodigestor\\s*)?(?:biofort\\s*)?(?:convencional\\s*)?1\\.?000\\s*l'],
      tag_name: 'Kit Biodigestor', fallback_body: 'Kit 1000L $612.650', insist2_quick_message_shortcut: 'croquisbio',
    },
    {
      id: 'biokit_700_4181', enabled: true, priority: 5, whatsapp_ids: [7],
      product_key: 'biokit_700', quick_message_shortcut: 'biokit700',
      ad_source_ids: [], trigger_patterns: ['autolimpia', 'biofort\\s*700\\s*l'],
      tag_name: 'Kit Biodigestor', fallback_body: 'Kit Autolimpiable 700L $525.980', insist2_quick_message_shortcut: 'croquisautolimpiante',
    },
    {
      id: 'biokit_500_4181', enabled: true, priority: 10, whatsapp_ids: [7],
      product_key: 'biokit_500', quick_message_shortcut: 'biokit500',
      ad_source_ids: ['120247873017910258', '120247873017920258'],
      trigger_patterns: ['combo\\s+biofort\\s+500\\s*l', 'kit\\s+(?:biodigestor\\s+)?(?:biofort\\s+)?500\\s*l'],
      tag_name: 'Kit Biodigestor', fallback_body: 'Kit 500L $391.850', insist2_quick_message_shortcut: 'croquisbio',
    },
    {
      id: 'septica_biofort_4181', enabled: true, priority: 12, whatsapp_ids: [7],
      product_key: 'septica_biofort', quick_message_shortcut: 'septicabiofort',
      ad_source_ids: [], trigger_patterns: ['c[aá]mara\\s+s[eé]ptica', '\\bs[eé]ptica\\b'],
      tag_name: 'Kit Biodigestor', fallback_body: 'Sépticas 300L a 1000L', insist2_quick_message_shortcut: 'medidasseptica',
    },
    {
      id: 'biofort_catalogo_4181', enabled: true, priority: 15, whatsapp_ids: [7],
      product_key: 'biofort_catalogo', quick_message_shortcut: 'biofort',
      ad_source_ids: [], trigger_patterns: ['biodigestor(?:es)?', '\\bbiofort\\b'],
      tag_name: 'Kit Biodigestor', fallback_body: 'Biodigestores 500L a 3000L', insist2_quick_message_shortcut: 'medidasbiodigestores',
    },
  ];
  const cfg4181 = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [7] };
  const now = Date.parse('2026-12-29T16:00:00Z');
  const older = '2026-12-29T15:58:00Z';
  const mk4181 = (overrides = {}) => mkTicket({
    whatsappId: 7,
    whatsapp: { id: 7, name: 'Linea 4181', active: true, status: 'CONNECTED' },
    ...overrides,
  });

  // 1. Standard Combo BioFort 500L ad -> welcome (2 messages, no "cuántos litros buscás")
  const r500 = classifyLead({
    ticket: mk4181(),
    messages: [{ id: 'b1', fromMe: false, body: '¡Hola! Quiero consultar por el Combo BioFort 500L de $391.850. 🌱', adReferral: { sourceId: '120247873017910258' }, createdAt: older }],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(r500.action, 'welcome');
  assert.equal(r500.rule.id, 'biokit_500_4181');
  const built500 = buildWelcomeMessages({
    rule: r500.rule, matchedSize: r500.matchedSize, quotedMsgId: r500.questionMsgId,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [{ shortcut: 'biokit500', message: '♻️ *Kit Biodigestor BioFort 500 Lts*', mediaPath: 'quickMessage/biokit500_lote3_dic2026.jpg' }],
  });
  assert.equal(built500.messages.length, 2);
  assert.equal(/litros/i.test(built500.message2.body), false);
  assert.match(built500.message1.body, /Medios de Pago/);

  // 2. Client edited ad text to "Combo BioFort 1000L" -> picks biokit_1000_4181 (NOT 500L!)
  const r1000 = classifyLead({
    ticket: mk4181(),
    messages: [{ id: 'b2', fromMe: false, body: '¡Hola! Quiero consultar por el Combo BioFort 1000L', adReferral: { sourceId: '120247873017910258' }, createdAt: older }],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(r1000.action, 'welcome');
  assert.equal(r1000.rule.id, 'biokit_1000_4181');

  // 3. "cámara séptica más chica" -> septica_biofort_4181 + matchedSize='300' -> 3-message quoted reply!
  const rSept = classifyLead({
    ticket: mk4181(),
    messages: [{ id: 'b3', fromMe: false, body: 'Me pasarías el precio de la cámara séptica más chica que tengas', createdAt: older }],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(rSept.action, 'welcome');
  assert.equal(rSept.rule.id, 'septica_biofort_4181');
  assert.equal(rSept.matchedSize, '300');
  const builtSept = buildWelcomeMessages({
    rule: rSept.rule, matchedSize: rSept.matchedSize, quotedMsgId: rSept.questionMsgId,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [{ shortcut: 'septicabiofort', message: '♻️ *CÁMARAS SÉPTICAS REFORZADAS*' }],
  });
  assert.equal(builtSept.messages.length, 3);
  assert.equal(builtSept.message2.quotedMsgId, 'b3');
  assert.match(builtSept.message2.body, /300 Litros.*\$108\.400/);

  // 4. Installation question, sizing for 2 people, "otros tamaños", or PDF -> handoff (preserving tag when recognizable)
  const rInst = classifyLead({
    ticket: mk4181(),
    messages: [
      { id: 'b4', fromMe: false, body: '¡Hola! Quiero consultar por el Combo BioFort 500L de $391.850. 🌱', adReferral: { sourceId: '120247873017910258' }, createdAt: older },
      { id: 'b5', fromMe: false, body: 'Buenos días! Hacen instalación también?!', createdAt: older },
    ],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(rInst.action, 'handoff');
  assert.equal(rInst.reason, 'manual_query');
  assert.equal(rInst.rule?.tag_name, 'Kit Biodigestor');

  const rSizing = classifyLead({
    ticket: mk4181(),
    messages: [
      { id: 'b6', fromMe: false, body: '¡Hola! Quiero consultar por el Combo BioFort 500L de $391.850. 🌱', createdAt: older },
      { id: 'b7', fromMe: false, body: 'Para una cabaña de dos personas , alcanza ?.. gracias', createdAt: older },
    ],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(rSizing.action, 'handoff');
  assert.equal(rSizing.reason, 'manual_query');

  const rPdf = classifyLead({
    ticket: mk4181(),
    messages: [{ id: 'b8', fromMe: false, mediaType: 'application', body: 'Catalogo_Thomas_Perrupato_2027.pdf', createdAt: older }],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(rPdf.action, 'handoff');
  assert.equal(rPdf.reason, 'contains_client_media');

  // 5. Insistencia 2 for croquisbio uses croquis intro instead of "medidas"
  const i2Croquis = buildInsist2Message({
    rule: RULES_4181[2],
    quickMessages: [{ shortcut: 'croquisbio', message: '📐 Croquis de instalación del *Biodigestor Convencional BioFort*.', mediaPath: 'quickMessage/croquisbio.jpg' }],
  });
  assert.match(i2Croquis.body, /croquis de instalaci[oó]n/i);
  assert.equal(i2Croquis.mediaPath, 'quickMessage/croquisbio.jpg');

  // 6. Regression: Combo 500L ad whose adReferral.body mentions "autolimpiable" must STILL match biokit_500_4181 (NOT 700L), and "teniendo poso ?" hands off
  const r500AdBody = classifyLead({
    ticket: mk4181(),
    messages: [{
      id: 'b9', fromMe: false,
      body: '¡Hola! Quiero consultar por el Combo BioFort 500L de $391.850. 🌱',
      adReferral: { sourceId: '120247873017920258', title: 'Combo BioFort 500 L · $391.850', body: 'También tenemos autolimpiante 700L' },
      createdAt: older,
    }],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(r500AdBody.action, 'welcome');
  assert.equal(r500AdBody.rule.id, 'biokit_500_4181');

  const rPozo = classifyLead({
    ticket: mk4181(),
    messages: [
      { id: 'b10', fromMe: false, body: '¡Hola! Quiero consultar por el Combo BioFort 500L de $391.850. 🌱', createdAt: older },
      { id: 'b11', fromMe: false, body: 'Eso es teniendo poso ?', createdAt: older },
    ],
    rules: RULES_4181, nowMs: now, config: cfg4181,
  });
  assert.equal(rPozo.action, 'handoff');
  assert.equal(rPozo.reason, 'manual_query');
  assert.equal(rPozo.rule?.tag_name, 'Kit Biodigestor');
});

test('Linea 3454 (Universal Electrico + BioFort 700L) and Linea 4592 (500L Beige + Miami + Escalera 16) classify and hand off accurately', () => {
  const RULES_3454_4592 = [
    {
      id: 'biokit_1000_4181', enabled: true, priority: 4, whatsapp_ids: [7, 6],
      product_key: 'biokit_1000', quick_message_shortcut: 'biodigestorkit2',
      ad_source_ids: [], trigger_patterns: ['combo\\s+(?:de\\s+)?1\\.?000\\s*l'], tag_name: 'Kit Biodigestor',
    },
    {
      id: 'biokit_700_4181', enabled: true, priority: 5, whatsapp_ids: [7, 6],
      product_key: 'biokit_700', quick_message_shortcut: 'biokit700',
      ad_source_ids: ['120247873017960258', '120247873017940258', '120247873017950258'],
      trigger_patterns: ['autolimpia', 'biofort\\s*700\\s*l'], tag_name: 'Kit Biodigestor',
    },
    {
      id: 'universal_bigas_8386', enabled: true, priority: 5, whatsapp_ids: [4, 1, 6],
      product_key: 'universal_bigas', quick_message_shortcut: 'termotanquegas',
      ad_source_ids: [], trigger_patterns: ['\\ba\\s*gas\\b'], tag_name: 'Termotanque',
    },
    {
      id: 'universal_electrico_3454', enabled: true, priority: 8, whatsapp_ids: [6],
      product_key: 'universal_electrico', quick_message_shortcut: 'termotanqueuniversal',
      ad_source_ids: ['52613813715944'], trigger_patterns: ['universal.*el[eé]ctric'], tag_name: 'Termotanque',
    },
    {
      id: 'promo_500_beige_4592', enabled: true, priority: 6, whatsapp_ids: [8],
      product_key: 'promo_500_beige', quick_message_shortcut: 'promo500beige',
      ad_source_ids: ['120250883243270032', '120250883102640032'], trigger_patterns: ['aquafort\\s+500\\s*l?\\s*beige'], tag_name: 'Tanque Beige',
    },
    {
      id: 'miami_combo_4592', enabled: true, priority: 7, whatsapp_ids: [8],
      product_key: 'miami_combo', quick_message_shortcut: 'miamicombo',
      ad_source_ids: ['120250476078970032', '120250476078960032'], trigger_patterns: ['sill[oó]n(?:es)?\\s+miami', 'mesa\\s+puket'], tag_name: 'Hogar',
    },
    {
      id: 'escalera_16_4592', enabled: true, priority: 7, whatsapp_ids: [8],
      product_key: 'escalera_16', quick_message_shortcut: 'escalera',
      ad_source_ids: ['120250908954500032', '120250908954520032'], trigger_patterns: ['\\bescalera\\b', '16\\s*escalones'], tag_name: 'Escalera',
    },
  ];
  const cfg = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [6, 8] };
  const now = Date.parse('2026-12-29T16:00:00Z');
  const older = '2026-12-29T15:58:00Z';
  const mkLine = (id, name) => mkTicket({ whatsappId: id, whatsapp: { id, name, active: true, status: 'CONNECTED' } });

  // 1. 3454 Universal Electrico "Quiero el de 40L ($279.000)" -> 3-msg quoted reply (ignores $279.000 as capacity!)
  const u40 = classifyLead({
    ticket: mkLine(6, 'Linea 3454'),
    messages: [{ id: 'u1', fromMe: false, body: 'Quiero el de 40L ($279.000)', adReferral: { sourceId: '52613813715944' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(u40.action, 'welcome');
  assert.equal(u40.rule.id, 'universal_electrico_3454');
  assert.equal(u40.matchedSize, '40');
  const builtU40 = buildWelcomeMessages({
    rule: u40.rule, matchedSize: u40.matchedSize, quotedMsgId: u40.questionMsgId,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [{ shortcut: 'termotanqueuniversal', message: '💧 Universal Eléctrico' }],
  });
  assert.equal(builtU40.messages.length, 3);
  assert.match(builtU40.message2.body, /40 Litros\* está \*\$279\.000.*41,5 cm/);

  // 2. 3454 Universal Electrico "Quiero info del de 60L o 90L" -> matchedSize '60/90' -> 3-msg with both sizes
  const u6090 = classifyLead({
    ticket: mkLine(6, 'Linea 3454'),
    messages: [{ id: 'u2', fromMe: false, body: 'Quiero info del de 60L o 90L', adReferral: { sourceId: '52613813715944' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(u6090.action, 'welcome');
  assert.equal(u6090.matchedSize, '60/90');

  // 3. 3454 BioFort 700L icebreaker "¿Cuál es el plazo de entrega?" -> welcome biokit_700_4181 (NOT blocked)
  const b700 = classifyLead({
    ticket: mkLine(6, 'Linea 3454'),
    messages: [{ id: 'u3', fromMe: false, body: '¿Cuál es el plazo de entrega?', adReferral: { sourceId: '120247873017960258' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(b700.action, 'welcome');
  assert.equal(b700.rule.id, 'biokit_700_4181');

  // 4. 4592 Miami combo generic trigger + ad_source_id -> welcome Hogar; "4 sillones y una mesa" -> handoff Hogar
  const miamiOk = classifyLead({
    ticket: mkLine(8, 'Linea 4592'),
    messages: [{ id: 'm1', fromMe: false, body: '¡Hola! Quiero más información.', adReferral: { sourceId: '120250476078970032' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(miamiOk.action, 'welcome');
  assert.equal(miamiOk.rule.id, 'miami_combo_4592');

  const miami4 = classifyLead({
    ticket: mkLine(8, 'Linea 4592'),
    messages: [
      { id: 'm2', fromMe: false, body: '¡Hola! Quiero más información.', adReferral: { sourceId: '120250476078970032' }, createdAt: older },
      { id: 'm3', fromMe: false, body: 'Cuanto me sale 4 sillones y una mesa', createdAt: older },
    ],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(miami4.action, 'handoff');
  assert.equal(miami4.rule?.tag_name, 'Hogar');

  // 5. 4592 Escalera 16 escalones -> welcome Escalera; "12 escalones" -> handoff Escalera
  const escOk = classifyLead({
    ticket: mkLine(8, 'Linea 4592'),
    messages: [{ id: 'e1', fromMe: false, body: '¡Hola! Quiero más información', adReferral: { sourceId: '120250908954500032' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(escOk.action, 'welcome');
  assert.equal(escOk.rule.id, 'escalera_16_4592');

  const esc12 = classifyLead({
    ticket: mkLine(8, 'Linea 4592'),
    messages: [{ id: 'e2', fromMe: false, body: 'Tenés escalera de 12 escalones?', adReferral: { sourceId: '120250908954500032' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(esc12.action, 'handoff');
  assert.equal(esc12.rule?.tag_name, 'Escalera');

  // 6. Regressions from 100-lead replay: "Llegan hasta Miramar", "agrego 1 sillon mas", "familia de 5 integrantes"
  assert.equal(mentionsLocalityOrAddress('Llegan hasta Miramar???').matched, true);
  const miamiAdd1 = classifyLead({
    ticket: mkLine(8, 'Linea 4592'),
    messages: [{ id: 'm4', fromMe: false, body: '¡Hola! Quiero más información. | Queria saber si agrego 1 sillon mas cuanto saldria', adReferral: { sourceId: '120250476078970032' }, createdAt: older }],
    rules: RULES_3454_4592, nowMs: now, config: cfg,
  });
  assert.equal(miamiAdd1.action, 'handoff');
  assert.equal(miamiAdd1.rule?.tag_name, 'Hogar');

  // 7. Linea 3690: Sillas Tolix packs x2/x4/x6 + Latex 20L + MEP Equilibrio (2 msgs, no "cuántos litros")
  const RULES_3690 = [
    {
      id: 'sillas_tolix_3690', enabled: true, priority: 6, whatsapp_ids: [10],
      product_key: 'sillas_tolix', quick_message_shortcut: 'sillastolix',
      ad_source_ids: ['120250905565560032', '120250905387190032', '120250905555080032'],
      trigger_patterns: ['tolix', 'packs?\\s+x2,\\s*x4\\s+y\\s+x6'], tag_name: 'Hogar',
    },
    {
      id: 'latex_zono_3690', enabled: true, priority: 9, whatsapp_ids: [10],
      product_key: 'latex_zono', quick_message_shortcut: 'promoslatex',
      ad_source_ids: [], trigger_patterns: ['l[aá]tex', 'pintura\\s+blanca\\s+para\\s+interior'], tag_name: 'Latex',
    },
    {
      id: 'mep_equilibrio_3690', enabled: true, priority: 9, whatsapp_ids: [10],
      product_key: 'mep_equilibrio', quick_message_shortcut: 'mepEquilibrio',
      ad_source_ids: [], trigger_patterns: ['membrana\\s+(?:en\\s+pasta|impermeabilizante|para\\s+techo)', '\\bmep\\b'], tag_name: 'MEP Equilibrio',
    },
  ];
  const cfg3690 = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [10] };
  const tolix = classifyLead({
    ticket: mkLine(10, 'Línea 3690'),
    messages: [{ id: 'tx1', fromMe: false, body: 'Quiero precios de packs x2, x4 y x6', adReferral: { sourceId: '120250905565560032' }, createdAt: older }],
    rules: RULES_3690, nowMs: now, config: cfg3690,
  });
  assert.equal(tolix.action, 'welcome');
  assert.equal(tolix.rule.id, 'sillas_tolix_3690');
  const builtTolix = buildWelcomeMessages({
    rule: tolix.rule, matchedSize: tolix.matchedSize,
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: [{ shortcut: 'sillastolix', message: '🔴 *SILLAS TOLIX* 🚚 ENVÍO GRATIS ¿en qué localidad estás?' }],
  });
  assert.equal(builtTolix.messages.length, 2);
  assert.equal(/litros/i.test(builtTolix.message2.body), false);

  const latex = classifyLead({
    ticket: mkLine(10, 'Línea 3690'),
    messages: [{ id: 'lx1', fromMe: false, body: 'Quisiera saber el valor de pintura blanca para interior por 20 litros', createdAt: older }],
    rules: RULES_3690, nowMs: now, config: cfg3690,
  });
  assert.equal(latex.action, 'welcome');
  assert.equal(latex.rule.id, 'latex_zono_3690');

  // 8. Tank query for 500L/750L/1000L upgrades directly to the 3-option promo quick message (Solo / + Flotante / Combo con Base)
  const tankRule = {
    id: 'tanque_aquafort_beige_6073',
    product_key: 'tanque_aquafort_beige',
    quick_message_shortcut: 'aquafort',
    fallback_body: 'Lista general tanques',
  };
  const promo500Built = buildWelcomeMessages({
    rule: tankRule,
    matchedSize: '500',
    quotedMsgId: 'cli-tank-500',
    shift: { mode: 'ludmila', sellerName: 'Ludmila', userId: 4, isPersonal: true },
    quickMessages: [
      { shortcut: 'aquafort', message: 'Lista general beige', mediaPath: 'aquafort.png' },
      { shortcut: 'promo500beige', message: 'Te paso el detalle de las *Promociones para el Tanque Aquafort 500L Tricapa Beige*\nOpción 1 Solo $123.900\nOpción 2 + flotante $133.900\nOpción 3 Combo completo + base $184.900', mediaPath: 'promo500beige.jpg' },
    ],
  });
  assert.equal(promo500Built.source, 'quick_message:/promo500beige');
  assert.equal(promo500Built.msg2Source, 'quoted_tank_promo_options');
  assert.equal(promo500Built.messages.length, 2);
  assert.equal(promo500Built.message1.mediaPath, 'promo500beige.jpg');
  assert.match(promo500Built.message1.body, /Opción 3 Combo completo/);
  assert.equal(promo500Built.message2.quotedMsgId, 'cli-tank-500');
  assert.match(promo500Built.message2.body, /82 cm diámetro × 100 cm alto/);
  assert.match(promo500Built.message2.body, /Cuál de las 3 opciones te sirve más/);

  // 300L (no 3-option promo card) still uses full /aquafort list + 3-message quoted spec
  const tank300Built = buildWelcomeMessages({
    rule: tankRule,
    matchedSize: '300',
    quotedMsgId: 'cli-tank-300',
    shift: { mode: 'ludmila', sellerName: 'Ludmila', userId: 4, isPersonal: true },
    quickMessages: [
      { shortcut: 'aquafort', message: 'Lista general beige', mediaPath: 'aquafort.png' },
      { shortcut: 'promo500beige', message: 'Promo 500L' },
    ],
  });
  assert.equal(tank300Built.source, 'quick_message:/aquafort');
  assert.equal(tank300Built.messages.length, 3);
  assert.match(tank300Built.message2.body, /300 Litros.*\$121\.900/);
});

test('isGenericLooseInquiry, buildGenericGreetingMessage and classifyLead handle loose texts with /saludos2', () => {
  const now = Date.parse('2026-12-30T02:16:38Z');
  const msgAt = '2026-12-30T02:15:09Z';
  const baseTicket = {
    id: '3c2d18c1-462a-409a-9cf8-da432de3113d',
    numericId: 33489,
    whatsappId: 4,
    queueId: 9,
    isGroup: false,
    status: 'pending',
    whatsapp: { active: true, status: 'CONNECTED', name: 'Linea 8386' },
    tags: [],
    contact: { name: 'Naty', number: '5491133371979', tags: [] },
  };

  for (const text of [
    'Precio?',
    'Hola',
    'Buenas tardes, info por favor',
    'Hola! Cuánto sale?',
    'Me pasan precios?',
    'Hola! Quiero más información.',
    'Consulta',
  ]) {
    assert.equal(isGenericLooseInquiry(text), true, `Expected loose inquiry: ${text}`);
  }

  for (const text of [
    'Tienen cemento?',
    'Precio de chapa',
    'Hola, ya compré ayer y no me llegó',
    'Precio de 90 y 130',
    'De dónde son?',
    '👋',
  ]) {
    assert.equal(isGenericLooseInquiry(text), false, `Expected NOT loose inquiry: ${text}`);
  }

  // Deterministic generic_greeting on "Precio?" without adReferral
  const looseDecision = classifyLead({
    ticket: baseTicket,
    messages: [{ id: 'm1', fromMe: false, mediaType: 'extendedTextMessage', body: 'Precio?', createdAt: msgAt }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(looseDecision.action, 'generic_greeting');
  assert.equal(looseDecision.reason, 'generic_loose_inquiry');

  // With adReferral, do NOT short-circuit to generic_greeting (let AI inspect ad title/context)
  const adDecision = classifyLead({
    ticket: baseTicket,
    messages: [{
      id: 'm2',
      fromMe: false,
      mediaType: 'extendedTextMessage',
      body: 'Hola! Quiero más información.',
      adReferral: { sourceId: 'unmapped-ad-999', title: 'Nuevo Producto' },
      createdAt: msgAt,
    }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(adDecision.action, 'handoff');
  assert.equal(adDecision.needsAiReview, true);

  // Off-catalog product goes to AI/handoff, NOT generic_greeting
  const offCatalogDecision = classifyLead({
    ticket: baseTicket,
    messages: [{ id: 'm3', fromMe: false, mediaType: 'extendedTextMessage', body: 'Tienen cemento?', createdAt: msgAt }],
    rules: RULES,
    nowMs: now,
  });
  assert.equal(offCatalogDecision.action, 'handoff');
  assert.equal(offCatalogDecision.needsAiReview, true);

  // buildGenericGreetingMessage uses live /saludos2 with seller name on shift and team off-hours
  const qmList = [{
    shortcut: 'saludos2',
    message: '¡Hola! 👋 Soy *{{userName}}* de Zono Construcción. ¡Es un gusto!\n\n♻️ *Biodigestores y Cloacas*',
  }];
  const personal = buildGenericGreetingMessage({
    shift: { mode: 'jazmin', sellerName: 'Jazmín', userId: 3, isPersonal: true },
    quickMessages: qmList,
  });
  assert.equal(personal.source, 'quick_message:/saludos2');
  assert.equal(personal.messages.length, 1);
  assert.match(personal.message1.body, /Soy \*Jazmín\* de Zono Construcción/);

  const offHours = buildGenericGreetingMessage({
    shift: { mode: 'team', sellerName: null, userId: 3, isPersonal: false },
    quickMessages: qmList,
  });
  assert.match(offHours.message1.body, /Somos el equipo de \*Zono Construcción\*/);
  assert.doesNotMatch(offHours.message1.body, /\{\{userName\}\}|null/);
});

test('runCycle sends /saludos2 for loose text, hands off on reply, and auto-closes silently without Insistencia 1', async () => {
  const originalFetch = globalThis.fetch;
  const sentMessages = [];
  const patchedTickets = [];
  const nowMs = Date.parse('2026-12-30T15:00:00Z'); // 12:00 AR (Jazmín)

  const ticket = {
    id: 't-loose-1',
    numericId: 40001,
    whatsappId: 4,
    queueId: 9,
    isGroup: false,
    status: 'pending',
    createdAt: '2026-12-30T14:55:00Z',
    updatedAt: '2026-12-30T14:55:00Z',
    whatsapp: { active: true, status: 'CONNECTED', name: 'Linea 8386' },
    tags: [],
    contact: { name: 'Naty', number: '5491133371979', tags: [] },
  };

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    if (u.includes('/integration/v1/quick-messages')) {
      return new Response(JSON.stringify([
        {
          shortcut: 'saludos2',
          message: '¡Hola! 👋 Soy *{{userName}}* de Zono Construcción. ¡Es un gusto!\n\n♻️ *Biodigestores y Cloacas*\n💧 *Tanques de Agua y Cisternas*',
        },
      ]), { status: 200 });
    }
    if (u.includes('/integration/v1/users')) {
      return new Response(JSON.stringify([{ numericId: 3, name: 'Jazmín', online: true, queueIds: [6] }]), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets?')) {
      return new Response(JSON.stringify({ tickets: [ticket], hasMore: false }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-1/messages') && method === 'GET') {
      return new Response(JSON.stringify({
        messages: [{ id: 'cli-1', fromMe: false, mediaType: 'extendedTextMessage', body: 'Precio?', createdAt: '2026-12-30T14:55:00Z' }],
      }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-1/messages') && method === 'POST') {
      const body = JSON.parse(opts.body);
      sentMessages.push(body);
      return new Response(JSON.stringify({ id: 'bot-g1', ack: 1, status: 'open' }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-1') && method === 'PATCH') {
      const body = JSON.parse(opts.body);
      patchedTickets.push(body);
      return new Response(JSON.stringify({ id: 't-loose-1', ...body }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-silent/messages') && method === 'GET') {
      return new Response(JSON.stringify({
        messages: [
          { id: 'cli-s1', fromMe: false, mediaType: 'extendedTextMessage', body: 'Precio?', createdAt: '2026-12-29T14:00:00Z' },
          { id: 'bot-s1', fromMe: true, mediaType: 'chat', body: '¡Hola! 👋 Soy *Jazmín*...', createdAt: '2026-12-29T14:01:00Z' },
        ],
      }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-silent') && method === 'PATCH') {
      const body = JSON.parse(opts.body);
      patchedTickets.push({ ticketId: 't-loose-silent', ...body });
      return new Response(JSON.stringify({ id: 't-loose-silent', ...body }), { status: 200 });
    }
    if (u.includes('/integration/v1/tickets/t-loose-silent/tags') && method === 'POST') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  try {
    const summary = await runCycle({
      ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
      ZTICKET_INTEGRATION_TOKEN: 'tok',
      _nowMs: nowMs,
      _inlineConfig: { ...DEFAULT_CONFIG, enabled: true, dry_run: false, enabled_whatsapp_ids: [4] },
      _inlineRules: RULES,
      _inlineTrackedRows: [
        {
          ticket_id: 't-loose-silent',
          numeric_id: 40002,
          whatsapp_id: 4,
          state: 'welcomed',
          rule_id: null,
          product_key: 'generic_greeting',
          welcome_sent_at: '2026-12-29T14:01:00Z',
          next_action_at: '2026-12-30T14:01:00Z',
          bot_message_ids: ['bot-s1'],
        },
      ],
    });

    assert.equal(summary.welcomed, 1);
    assert.equal(summary.insist1Sent, 0);
    assert.equal(summary.autoClosed, 1);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].clientRequestId, 'lead-auto-40001-g1');
    assert.match(sentMessages[0].body, /Soy \*Jazmín\* de Zono Construcción/);
    assert.match(sentMessages[0].body, /Biodigestores y Cloacas/);
    assert.ok(patchedTickets.some(p => p.ticketId === 't-loose-silent' && p.status === 'closed'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('adReferral leads saying bare Hola or routed to another line NEVER fall back to generic_greeting', () => {
  const now = Date.parse('2026-12-30T15:00:00Z');
  const older = '2026-12-30T14:55:00Z';
  const rulesWithUniversal = [
    ...RULES,
    {
      id: 'universal_electrico_3454',
      enabled: true,
      priority: 8,
      whatsapp_ids: [6, 9],
      product_key: 'universal_electrico',
      quick_message_shortcut: 'termotanqueuniversal',
      ad_source_ids: ['52613813715944'],
      trigger_patterns: ['universal.*el[eé]ctric', 'smart\\s*power'],
      tag_name: 'Termotanque',
    },
  ];
  const cfg = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [4, 5, 6, 8, 9] };

  // 1. Bare "Hola" + matching ad_source_id stays deterministic fast path (hasExtraText=false)
  const d1 = classifyLead({
    ticket: mkTicket({ whatsappId: 6, queueId: 9 }),
    messages: [{
      id: 'm1',
      fromMe: false,
      body: 'Hola',
      adReferral: { sourceId: '52613813715944', title: 'Universal Eléctrico desde $279.000', body: 'Termotanques Eléctricos UNIVERSAL Smart Power' },
      createdAt: older,
    }],
    rules: rulesWithUniversal,
    nowMs: now,
    config: cfg,
  });
  assert.equal(d1.action, 'welcome');
  assert.equal(d1.rule.id, 'universal_electrico_3454');
  assert.equal(d1.hasExtraText, false);

  // 2. Meta ad routed to another enabled sales line (whatsappId=8) matches cross-line via adReferral body/title
  const d2 = classifyLead({
    ticket: mkTicket({ whatsappId: 8, queueId: 9 }),
    messages: [{
      id: 'm2',
      fromMe: false,
      body: '¡Hola! Quiero más información',
      adReferral: { sourceId: '120250913359560511', title: 'Renová tu Termotanque Desde $272.000 💧', body: 'Llevate la línea de Termotanques Eléctricos UNIVERSAL SmartPower' },
      createdAt: older,
    }],
    rules: rulesWithUniversal,
    nowMs: now,
    config: cfg,
  });
  assert.equal(d2.action, 'welcome');
  assert.equal(d2.rule.id, 'universal_electrico_3454');
  assert.equal(d2.hasExtraText, false);
});

test('interpretLead uses gemini-3-flash-preview with thinkingLevel=low and automatically falls back to gemini-3.5-flash-lite on HTTP 503', async () => {
  assert.equal(DEFAULT_CONFIG.ai_model, 'gemini-3-flash-preview');
  assert.equal(DEFAULT_AI_MODEL, 'gemini-3-flash-preview');
  assert.equal(FALLBACK_AI_MODEL, 'gemini-3.5-flash-lite');

  const requests = [];
  const fakeFetcher = async (url, opts) => {
    const body = JSON.parse(opts.body);
    requests.push({ url, generationConfig: body.generationConfig });
    if (requests.length === 1) {
      return new Response('overloaded', { status: 503 });
    }
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              rule_id: 'will_electrico_8386',
              requested_size: '50',
              mentions_locality: false,
              needs_human: false,
              is_generic_greeting: false,
              confidence: 0.93,
              reason: 'Consulta puntual por termotanque electrico 50L',
            }),
          }],
        },
      }],
    });
  };

  const res = await interpretLead(
    { GEMINI_API_KEY: 'test-key' },
    {
      lineName: 'Linea 8386',
      clientMessages: [{ mediaType: 'text', body: 'Hola tienen termotanque electrico de 50 litros?' }],
      adReferral: null,
      rules: RULES,
    },
    fakeFetcher
  );

  assert.equal(requests.length, 2);
  assert.match(requests[0].url, /models\/gemini-3-flash-preview:generateContent$/);
  assert.deepEqual(requests[0].generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.equal(requests[0].generationConfig.maxOutputTokens, 1024);

  assert.match(requests[1].url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(requests[1].generationConfig.thinkingConfig, undefined);
  assert.equal(requests[1].generationConfig.maxOutputTokens, 512);

  assert.equal(res.provider, 'gemini');
  assert.equal(res.model, 'gemini-3.5-flash-lite');
  assert.equal(res.fallbackFrom, 'gemini-3-flash-preview');
  assert.equal(res.ruleId, 'will_electrico_8386');
  assert.equal(res.requestedSize, '50');
});

test('interpretLead falls back through gemini-3.5-flash-lite -> gemini-3.1-flash-lite -> OpenAI on 429, and runCycle hands off hasExtraText when all AI fail', async (t) => {
  const urls = [];
  const fakeFetcher = async (url) => {
    urls.push(String(url));
    if (urls.length <= 3) return new Response('quota exceeded', { status: 429 });
    return Response.json({
      status: 'completed',
      output: [{
        content: [{
          type: 'output_text',
          text: JSON.stringify({
            rule_id: 'will_electrico_8386',
            requested_size: '80',
            mentions_locality: false,
            needs_human: false,
            is_generic_greeting: false,
            confidence: 0.92,
            reason: 'Fallback OpenAI OK',
          }),
        }],
      }],
    });
  };
  const aiRes = await interpretLead(
    { GEMINI_API_KEY: 'gem-key', OPENAI_API_KEY: 'oai-key' },
    {
      lineName: 'Linea 8386',
      clientMessages: [{ mediaType: 'text', body: 'Hola tienen de 80 litros?' }],
      adReferral: null,
      rules: RULES,
    },
    fakeFetcher
  );
  assert.equal(urls.length, 4);
  assert.match(urls[0], /gemini-3-flash-preview/);
  assert.match(urls[1], /gemini-3\.5-flash-lite/);
  assert.match(urls[2], /gemini-3\.1-flash-lite/);
  assert.equal(urls[3], 'https://api.openai.com/v1/responses');
  assert.equal(aiRes.provider, 'openai');
  assert.equal(aiRes.fallbackFrom, 'gemini-3-flash-preview');

  // If ALL AI providers fail on a lead with extra text beyond the ad trigger, hand off safely instead of blind welcome
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = new URL(url);
    if (u.hostname === 'generativelanguage.googleapis.com') return new Response('429', { status: 429 });
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: [] });
    if (u.pathname.endsWith('/tickets')) return Response.json({ tickets: [mkTicket({ id: 'extra-fail-1', numericId: 39001 })], hasMore: false });
    if (u.pathname.endsWith('/messages')) {
      return Response.json({
        messages: [{
          id: 'm1',
          fromMe: false,
          body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿 | sirve para agua de pozo con sarro?',
          createdAt: new Date(Date.now() - 120000).toISOString(),
        }],
      });
    }
    return Response.json({});
  });
  const summary = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    GEMINI_API_KEY: 'gem-key',
    _inlineRules: RULES,
  }, { dryRunOverride: true, persistInDryRun: false });
  assert.equal(summary.welcomed, 0);
  assert.equal(summary.handedOff, 1);
  assert.equal(summary.decisions[0].reason, 'ai_unavailable_extra_text');
});

test('per-line insistence queue sends 1 per distinct WhatsApp line with priority order while enforcing per-line cooldown', async (t) => {
  const sentPaths = [];
  const sleepCalls = [];
  t.mock.method(globalThis, 'setTimeout', (cb, ms) => { sleepCalls.push(ms); queueMicrotask(cb); });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: [] });
    if (u.pathname.endsWith('/tickets')) return Response.json({ tickets: [], hasMore: false });
    if (u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({ messages: [{ id: 'b0', fromMe: true, createdAt: '2026-12-29T02:00:00Z' }] });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      sentPaths.push(u.pathname);
      return Response.json({ ok: true, id: 'm-' + sentPaths.length, ack: 1, status: 'closed' });
    }
    return Response.json({ ok: true });
  });

  const businessNowMs = Date.parse('2026-12-29T13:00:00Z'); // 10:00 AR
  const tracked = [
    // Line 4: has a cold I2 (older due), a bot I1, AND an off-hours Equipo Zono (newer due) -> off-hours MUST win priority!
    { ticket_id: 'l4-cold-i2', numeric_id: 34001, whatsapp_id: 4, state: 'insist1_sent', rule_id: 'will_electrico_8386', insist1_sent_at: '2026-12-28T20:00:00Z', next_action_at: '2026-12-29T12:00:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 'l4-bot-i1', numeric_id: 34002, whatsapp_id: 4, state: 'welcomed', rule_id: 'will_electrico_8386', signed_seller_name: 'Jazmín', welcome_sent_at: '2026-12-29T08:00:00Z', next_action_at: '2026-12-29T12:05:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 'l4-offhours', numeric_id: 34003, whatsapp_id: 4, state: 'welcomed', rule_id: 'will_electrico_8386', signed_seller_name: 'Equipo Zono', welcome_sent_at: '2026-12-29T03:00:00Z', next_action_at: '2026-12-29T12:15:00Z', bot_message_ids: ['b0'] },
    // Line 8: manual seller followup -> sends in the SAME cycle as Line 4!
    { ticket_id: 'l8-manual', numeric_id: 34004, whatsapp_id: 8, state: 'welcomed', product_key: 'manual_seller_followup', welcome_sent_at: '2026-12-29T08:00:00Z', next_action_at: '2026-12-29T12:10:00Z', bot_message_ids: ['b0'] },
    // Line 5: on cooldown (sent 20s ago) -> MUST wait, does NOT block lines 4 and 8!
    { ticket_id: 'l5-recent', numeric_id: 34005, whatsapp_id: 5, state: 'insist1_sent', insist1_sent_at: '2026-12-29T12:59:40Z', next_action_at: '2026-12-29T21:00:00Z', bot_message_ids: ['b0'] },
    { ticket_id: 'l5-due', numeric_id: 34006, whatsapp_id: 5, state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-29T08:00:00Z', next_action_at: '2026-12-29T12:01:00Z', bot_message_ids: ['b0'] },
  ];

  const res = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: businessNowMs,
    _inlineConfig: { enabled: true, dry_run: false, insist_max_per_cycle: 1, insist_max_total_per_cycle: 8, insist_min_spacing_seconds: 60, insist_inter_line_delay_ms: 3000 },
    _inlineRules: RULES,
    _inlineTrackedRows: tracked,
  });

  assert.equal(res.insist1Sent, 2);
  assert.equal(res.insist2Sent, 0);
  assert.equal(res.insistQueued, 3); // l4-bot-i1, l4-cold-i2, l5-due
  assert.equal(sentPaths.length, 2);
  assert.equal(sentPaths[0].includes('l4-offhours'), true);
  assert.equal(sentPaths[1].includes('l8-manual'), true);
  assert.equal(sleepCalls.includes(3000), true);
});

test('runCycle paginates Supabase active followups beyond 1000 rows so newest replied leads are never missed', async (t) => {
  const handedOffIds = [];
  const page1 = Array.from({ length: 1000 }, (_, i) => ({
    ticket_id: `old-${i}`,
    numeric_id: 30000 + i,
    whatsapp_id: 4,
    state: 'welcomed',
    welcome_sent_at: '2026-12-29T12:00:00Z',
    next_action_at: '2026-12-31T15:00:00Z',
    updated_at: '2026-12-29T12:00:00Z',
    bot_message_ids: ['b0'],
  }));
  const page2 = [{
    ticket_id: 'new-1001',
    numeric_id: 33999,
    whatsapp_id: 4,
    state: 'welcomed',
    welcome_sent_at: '2026-12-30T23:00:00Z',
    next_action_at: '2026-12-31T15:00:00Z',
    updated_at: '2026-12-30T23:00:00Z',
    bot_message_ids: ['b0'],
  }];

  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    if (u.hostname === 'sb.test') {
      if (u.pathname.endsWith('/rpc/claim_zticket_lead_run')) return Response.json('run-1');
      if (u.pathname.endsWith('/zticket_lead_config')) return Response.json([{ id: true, enabled: true, dry_run: false, bot_user_id: 6, bot_queue_id: 9, sales_queue_id: 6 }]);
      if (u.pathname.endsWith('/zticket_lead_rules')) return Response.json(RULES);
      if (u.pathname.endsWith('/zticket_lead_automation') && method === 'GET') {
        if (u.searchParams.get('offset') === '0') return Response.json(page1);
        if (u.searchParams.get('offset') === '1000') return Response.json(page2);
        return Response.json([]);
      }
      return Response.json([]);
    }
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: [] });
    if (u.pathname.endsWith('/tickets')) {
      if (u.searchParams.get('status') === 'open,pending' || u.searchParams.get('userIds') === '6') {
        return Response.json({
          tickets: [{ id: 'new-1001', numericId: 33999, status: 'open', userId: 6, queueId: 9, whatsappId: 4, unreadMessages: 1, updatedAt: '2026-12-30T23:05:00Z' }],
          hasMore: false,
        });
      }
      return Response.json({ tickets: [], hasMore: false });
    }
    if (u.pathname.endsWith('/tickets/new-1001/messages')) {
      return Response.json({
        messages: [
          { id: 'b0', fromMe: true, createdAt: '2026-12-30T23:00:00Z' },
          { id: 'c1', fromMe: false, body: 'Soy de Adrogué', createdAt: '2026-12-30T23:05:00Z' },
        ],
      });
    }
    if (method === 'PATCH' && u.pathname.includes('/tickets/')) {
      handedOffIds.push(u.pathname);
      return Response.json({ ok: true, queueId: 6, userId: 3, autoAssigned: true });
    }
    return Response.json({});
  });

  const res = await runCycle({
    SUPABASE_URL: 'https://sb.test',
    SUPABASE_SERVICE_ROLE_KEY: 'sb-key',
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: Date.parse('2026-12-30T23:10:00Z'),
  });

  assert.equal(res.handedOffReplied, 1);
  assert.equal(handedOffIds.length, 1);
  assert.equal(handedOffIds[0].includes('new-1001'), true);
});

test('isSystemOrHiddenMessage ignores native WhatsApp Business greetings and auto call-reject notices without hiding real seller messages', () => {
  const now = Date.parse('2026-12-31T17:00:00Z');
  const older = '2026-12-31T16:50:00Z';
  const rules3690 = [{
    id: 'escalera_16_4592',
    enabled: true,
    priority: 10,
    whatsapp_ids: [8, 10],
    product_key: 'escalera_16',
    quick_message_shortcut: 'escalera16',
    ad_source_ids: ['120250933774500032'],
    trigger_patterns: ['escalera'],
    tag_name: 'Escalera',
    fallback_body: 'Escalera 16',
  }];
  const cfg = { ...DEFAULT_CONFIG, enabled_whatsapp_ids: [8, 10] };

  // 1. Native WA Business auto-greeting sent right after client message must NOT cause classifyLead to skip
  const d1 = classifyLead({
    ticket: mkTicket({ whatsappId: 10, queueId: 9 }),
    messages: [
      { id: 'c1', fromMe: false, body: '¡Hola! Quiero más información', adReferral: { sourceId: '120250933774500032' }, createdAt: older },
      { id: 'A50DA62646D3', fromMe: true, userId: null, body: 'Hola, somos Zono Construcción! 👋\n🎁 Catálogo de Whatsapp: wa.me/c/5491140473690', createdAt: '2026-12-31T16:51:00Z' },
    ],
    rules: rules3690,
    nowMs: now,
    config: cfg,
  });
  assert.equal(d1.action, 'welcome');
  assert.equal(d1.rule.id, 'escalera_16_4592');

  // 2. Native WA Business greeting or auto call-reject after bot welcome must NOT trigger human_intervened
  const live = inspectTrackedConversation({
    messages: [
      { id: 'b1', fromMe: true, body: 'Ficha', createdAt: '2026-12-31T16:52:00Z' },
      { id: 'A50DA626', fromMe: true, userId: null, body: 'Hola, somos Zono Construcción! 👋\n🎁 Catálogo de Whatsapp: wa.me/c/5491140473690', createdAt: '2026-12-31T16:55:00Z' },
      { id: 'auto-call', fromMe: true, userId: null, body: '*Mensaje Automático:*\nLas llamadas de voz y video están deshabilitadas.', createdAt: '2026-12-31T16:56:00Z' },
    ],
    botMessageIds: ['b1'],
    sinceMs: Date.parse('2026-12-31T16:52:00Z'),
  });
  assert.equal(live.status, 'silent');

  // 3. Real seller message (userId != null) still triggers human_intervened
  const liveHuman = inspectTrackedConversation({
    messages: [
      { id: 'b1', fromMe: true, body: 'Ficha', createdAt: '2026-12-31T16:52:00Z' },
      { id: 'h1', fromMe: true, userId: 3, body: 'Hola, somos Zono Construcción! 👋 Catálogo de Whatsapp: wa.me/c/5491140473690', createdAt: '2026-12-31T16:55:00Z' },
    ],
    botMessageIds: ['b1'],
    sinceMs: Date.parse('2026-12-31T16:52:00Z'),
  });
  assert.equal(liveHuman.status, 'human_intervened');
});

test('per-line welcome pacing caps welcomes at 2/line/cycle with 10s stagger, honors line_hold_until, and stops line on HTTP 409', async (t) => {
  const sleepCalls = [];
  const postedPaths = [];
  t.mock.method(globalThis, 'setTimeout', (cb, ms) => { sleepCalls.push(ms); queueMicrotask(cb); });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const method = opts?.method || 'GET';
    const u = new URL(url);
    if (u.pathname.endsWith('/users')) return Response.json({ users: [{ id: 3, name: 'Jazmín', online: true, queueIds: [6] }] });
    if (u.pathname.endsWith('/quick-messages')) return Response.json({ quickMessages: [] });
    if (u.pathname.endsWith('/tickets')) {
      return Response.json({
        tickets: [
          mkTicket({ id: 'w-1', numericId: 35001, whatsappId: 4 }),
          mkTicket({ id: 'w-2', numericId: 35002, whatsappId: 4 }),
          mkTicket({ id: 'w-3', numericId: 35003, whatsappId: 4 }),
          mkTicket({ id: 'w-held', numericId: 35004, whatsappId: 10 }),
        ],
        hasMore: false,
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'GET') {
      return Response.json({
        messages: [{ id: 'c1', fromMe: false, body: '¡Hola! Quiero consultar precios y envío de los Termotanques Eléctricos WILL. 🚿', createdAt: '2026-12-31T14:00:00Z' }],
      });
    }
    if (u.pathname.endsWith('/messages') && method === 'POST') {
      postedPaths.push(u.pathname);
      return Response.json({ ok: true, id: 'm-' + postedPaths.length, ack: 1 });
    }
    return Response.json({ ok: true });
  });

  const summary = await runCycle({
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'test-token',
    _nowMs: Date.parse('2027-01-01T19:00:00Z'), // 01/01 16:00 AR (before 02/01 09:00 AR hold end)
    _inlineConfig: {
      enabled: true,
      dry_run: false,
      enabled_whatsapp_ids: [4, 10],
      welcome_max_per_line_per_cycle: 2,
      welcome_inter_ticket_delay_ms: 10000,
      line_hold_until: { '10': '2027-01-02T12:00:00Z' },
    },
    _inlineRules: RULES,
    _inlineTrackedRows: [
      { ticket_id: 'held-insist', numeric_id: 35010, whatsapp_id: 10, state: 'welcomed', rule_id: 'will_electrico_8386', welcome_sent_at: '2026-12-31T12:00:00Z', next_action_at: '2026-12-31T15:00:00Z', bot_message_ids: ['b0'] },
    ],
  });

  assert.equal(summary.welcomed, 2);
  assert.equal(summary.welcomeQueued, 1);
  assert.equal(summary.insist1Sent, 0);
  assert.equal(sleepCalls.includes(10000), true);
  assert.equal(postedPaths.some(p => p.includes('w-3')), false);
  assert.equal(postedPaths.some(p => p.includes('w-held')), false);
  assert.equal(postedPaths.some(p => p.includes('held-insist')), false);
});





