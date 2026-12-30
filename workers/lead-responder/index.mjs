import {
  DEFAULT_CONFIG,
  buildGenericGreetingMessage,
  buildInsist1Message,
  buildInsist2Message,
  buildWelcomeMessages,
  classifyLead,
  formatDailyReport,
  inspectTrackedConversation,
  isInsistBusinessHours,
  isSystemOrHiddenMessage,
  matchesInsist1Message,
  nextInsistWindow,
  resolveShift,
} from './core.mjs';
import { DEFAULT_AI_MIN_CONFIDENCE, DEFAULT_AI_MODEL, interpretLead } from './interpret.mjs';

const REPORT_GROUP = '-5320088914';

function zticketBase(env) {
  return String(env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
}

async function zticket(env, path, { method, params, body } = {}) {
  const url = new URL(zticketBase(env) + '/integration/v1' + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
  }
  const actualMethod = method || (body !== undefined ? 'POST' : 'GET');
  const res = await fetch(url, {
    method: actualMethod,
    headers: {
      Authorization: 'Bearer ' + env.ZTICKET_INTEGRATION_TOKEN,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const result = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, result };
}

function createDb(env) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '') + '/rest/v1/';
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return async function db(path, { method = 'GET', body, prefer } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw Error(`Supabase HTTP ${res.status}: ${text.slice(0, 200)}`);
    return json;
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sendMessageWithAck(env, ticketId, payload) {
  const res = await zticket(env, `/tickets/${ticketId}/messages`, { method: 'POST', body: payload });
  if (!res.ok) throw Error(`ZTicket envío falló (HTTP ${res.status})`);
  const sentId = res.result?.id;
  const ticketStatus = res.result?.status ?? null;
  if (res.result?.ack >= 1) return { id: sentId, ack: res.result.ack, mediaType: res.result.mediaType ?? null, status: ticketStatus };
  for (const delay of [1000, 2500, 5000, 8000]) {
    await sleep(delay);
    if (!sentId) break;
    const check = await zticket(env, `/messages/${encodeURIComponent(sentId)}`).catch(() => null);
    if (check?.ok && check.result?.ack >= 1) {
      return { id: check.result.id, ack: check.result.ack, mediaType: check.result.mediaType ?? null, status: ticketStatus };
    }
  }
  return { id: sentId || null, ack: res.result?.ack ?? 0, mediaType: res.result?.mediaType ?? null, status: ticketStatus };
}

async function patchTicketSafe(env, ticketId, patch) {
  const res = await zticket(env, `/tickets/${ticketId}`, { method: 'PATCH', body: patch });
  if (res.status === 404 || res.status === 405) {
    return { supported: false, ok: false, status: res.status };
  }
  return { supported: true, ok: res.ok, status: res.status, result: res.result };
}

async function listQuickMessagesSafe(env) {
  const res = await zticket(env, '/quick-messages').catch(() => ({ ok: false, status: 0, result: null }));
  if (!res.ok) return { supported: false, items: [] };
  const items = Array.isArray(res.result) ? res.result : (res.result?.quickMessages || res.result?.records || []);
  return { supported: true, items };
}

async function listUsersSafe(env) {
  const res = await zticket(env, '/users').catch(() => ({ ok: false, status: 0, result: null }));
  if (!res.ok) return [];
  return Array.isArray(res.result) ? res.result : (res.result?.users || []);
}

async function handoffToSales(env, ticketId, config, shift) {
  const actorField = config.bot_user_id ? { actorUserId: Number(config.bot_user_id) } : {};
  if (config.sales_queue_id) {
    const res = await patchTicketSafe(env, ticketId, {
      queueId: Number(config.sales_queue_id),
      autoAssign: true,
      ...actorField,
    });
    if (res.ok) {
      return {
        assignedUserId: res.result?.userId ?? null,
        status: res.result?.status || null,
        queueId: res.result?.queueId ?? Number(config.sales_queue_id),
        autoAssigned: Boolean(res.result?.autoAssigned),
      };
    }
  }
  // Fallback if sales_queue_id is not configured or patch failed
  const fallback = await patchTicketSafe(env, ticketId, { userId: shift.userId, status: 'open', ...actorField });
  return {
    assignedUserId: fallback.result?.userId ?? shift.userId,
    status: fallback.result?.status || 'open',
    queueId: config.sales_queue_id || null,
    autoAssigned: false,
  };
}

async function fetchCandidateTickets(env, enabledWhatsappIds, { includeOpen = false } = {}) {
  const statuses = includeOpen ? ['pending', 'open'] : ['pending'];
  const map = new Map();
  for (const status of statuses) {
    let cursor;
    for (let page = 0; page < 4; page++) {
      const res = await zticket(env, '/tickets', {
        params: {
          status,
          onlyActiveLines: 'true',
          cursorUpdatedAt: cursor?.updatedAt,
          cursorId: cursor?.id,
        },
      });
      if (!res.ok) throw Error(`ZTicket /tickets HTTP ${res.status}`);
      const batch = res.result?.tickets || [];
      for (const t of batch) {
        if (t.isGroup) continue;
        if (enabledWhatsappIds.length && !enabledWhatsappIds.includes(Number(t.whatsappId))) continue;
        map.set(t.id, t);
      }
      const last = batch[batch.length - 1];
      if (!res.result?.hasMore || !last || cursor?.id === last.id) break;
      cursor = last;
    }
  }
  return [...map.values()];
}

async function fetchRecentTicketsAllLines(env, sinceMs, { statuses = ['closed', 'open'], maxPagesPerStatus = 2, maxItems = 40 } = {}) {
  const map = new Map();
  for (const status of statuses) {
    let cursor;
    for (let page = 0; page < maxPagesPerStatus; page++) {
      const res = await zticket(env, '/tickets', {
        params: {
          status,
          onlyActiveLines: 'true',
          cursorUpdatedAt: cursor?.updatedAt,
          cursorId: cursor?.id,
        },
      });
      if (!res.ok) break;
      const batch = res.result?.tickets || [];
      let reachedOlder = false;
      for (const t of batch) {
        if (t.isGroup) continue;
        const updMs = Date.parse(t.updatedAt || t.createdAt);
        if (Number.isFinite(updMs) && updMs < sinceMs) {
          reachedOlder = true;
          continue;
        }
        map.set(t.id, t);
        if (map.size >= maxItems) return [...map.values()];
      }
      const last = batch[batch.length - 1];
      if (!res.result?.hasMore || !last || cursor?.id === last.id || reachedOlder) break;
      cursor = last;
    }
  }
  return [...map.values()];
}

export async function runCycle(env, { dryRunOverride = null, includeOpenInDryRun = false, persistInDryRun = true, maxTickets = 40 } = {}) {
  const db = env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? createDb(env) : null;
  const nowMs = Number.isFinite(env._nowMs) ? env._nowMs : Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const cfgRow = db ? (await db('zticket_lead_config?id=eq.true'))?.[0] : (env._inlineConfig || null);
  const config = { ...DEFAULT_CONFIG, ...(cfgRow || {}) };
  const dryRun = dryRunOverride !== null ? Boolean(dryRunOverride) : Boolean(config.dry_run);

  if (!dryRun && !config.enabled) {
    return { skipped: true, reason: 'Automatización desactivada en zticket_lead_config' };
  }

  let runId = null;
  if (db && (!dryRun || persistInDryRun)) {
    const runKey = `${dryRun ? 'dry' : 'live'}:${new Date(nowMs).toISOString().slice(0, 16)}`;
    runId = await db('rpc/claim_zticket_lead_run', {
      method: 'POST',
      body: { p_key: runKey, p_mode: dryRun ? 'dry_run' : 'live' },
    });
    if (!runId) return { skipped: true, reason: 'Otra ejecución en curso o ya ejecutada en este minuto' };
  }

  const summary = {
    dryRun,
    at: nowIso,
    quickMessagesSupported: false,
    scanned: 0,
    welcomed: 0,
    insist1Sent: 0,
    insist2Sent: 0,
    insistQueued: 0,
    manualInsist1Tracked: 0,
    manualFollowupQueued: 0,
    handedOff: 0,
    handedOffLocality: 0,
    handedOffReplied: 0,
    autoClosed: 0,
    waitingDebounce: 0,
    skipped: 0,
    errors: 0,
    decisions: [],
  };

  try {
    const rules = db
      ? await db('zticket_lead_rules?enabled=eq.true&order=priority.asc')
      : (env._inlineRules || []);
    const rulesById = new Map(rules.map(r => [r.id, r]));

    const [qm, usersList] = await Promise.all([
      listQuickMessagesSafe(env),
      listUsersSafe(env),
    ]);
    summary.quickMessagesSupported = qm.supported;

    // 1. Scan new incoming leads on enabled lines
    const candidates = await fetchCandidateTickets(env, config.enabled_whatsapp_ids || [4], {
      includeOpen: dryRun && includeOpenInDryRun,
    });
    const trackedRows = db
      ? await db('zticket_lead_automation?select=*')
      : (env._inlineTrackedRows || []);
    const trackedById = new Map(trackedRows.map(r => [r.ticket_id, r]));

    const detectFloorMs = config.detect_from ? Date.parse(config.detect_from) : 0;

    for (const ticket of candidates.slice(0, maxTickets)) {
      const inBotQueue = Boolean(config.bot_queue_id && Number(ticket.queueId) === Number(config.bot_queue_id));
      // Never touch pending tickets already routed to another human department (e.g. Ventas=6, Cotizaciones Envíos=8)
      if (!dryRun && config.bot_queue_id && ticket.queueId && !inBotQueue) continue;

      const existing = trackedById.get(ticket.id);
      const reopenedInBotQueue = Boolean(
        existing &&
        ['handed_off', 'auto_closed', 'skipped_manual'].includes(existing.state) &&
        ticket.status === 'pending' &&
        inBotQueue
      );
      if (existing && existing.state !== 'pending_debounce' && !reopenedInBotQueue) continue;

      const activityMs = Date.parse(ticket.updatedAt || ticket.createdAt);
      if (detectFloorMs && activityMs < detectFloorMs && (!dryRun || ticket.status === 'open')) continue;

      summary.scanned++;
      try {
        const msgRes = await zticket(env, `/tickets/${ticket.id}/messages`);
        if (!msgRes.ok) throw Error(`Mensajes HTTP ${msgRes.status}`);
        const messages = msgRes.result?.messages || [];

        let decision = reopenedInBotQueue
          ? { action: 'handoff', reason: 'reopened_returning_contact' }
          : classifyLead({ ticket, messages, rules, nowMs, config });
        const shift = resolveShift(nowMs, config, usersList);
        const visibleCli = messages.filter(m => !m.isDeleted && !m.isNote && m.mediaType !== 'systemEvent' && !m.fromMe);
        const firstCliAt = visibleCli[0]?.createdAt || ticket.createdAt;
        const lastCliAt = visibleCli[visibleCli.length - 1]?.createdAt || ticket.updatedAt;

        // Hybrid AI fallback/verification: ONLY when rules saw free/extra text (never on pure ad triggers -> $0 fast path)
        const shouldInvokeAi = Boolean(
          config.ai_enabled !== false &&
          (env.GEMINI_API_KEY || env.OPENAI_API_KEY) &&
          visibleCli.length > 0 &&
          (decision.needsAiReview || (decision.action === 'welcome' && decision.hasExtraText))
        );
        let aiMeta = null;
        if (shouldInvokeAi) {
          const lineRules = rules.filter(r => !r.whatsapp_ids?.length || r.whatsapp_ids.includes(Number(ticket.whatsappId)));
          const adReferral = visibleCli.find(m => m.adReferral?.sourceId || m.adReferral?.title)?.adReferral || null;
          try {
            aiMeta = await interpretLead(env, {
              lineName: ticket.whatsapp?.name,
              clientMessages: visibleCli,
              adReferral,
              rules: lineRules,
              model: config.ai_model || DEFAULT_AI_MODEL,
            });
            const minConf = Number(config.ai_min_confidence ?? DEFAULT_AI_MIN_CONFIDENCE);
            const aiRule = aiMeta?.ruleId ? rulesById.get(aiMeta.ruleId) || null : null;
            if (aiMeta) {
              if (aiMeta.mentionsLocality) {
                decision = { action: 'handoff', reason: 'ai_mentions_locality', detail: aiMeta.reason, rule: aiRule || decision.rule || null, aiMeta };
              } else if (!aiRule && !adReferral && !decision.rule && aiMeta.isGenericGreeting && aiMeta.confidence >= minConf) {
                decision = {
                  action: 'generic_greeting',
                  reason: 'ai_generic_greeting',
                  detail: `${aiMeta.reason} (conf:${aiMeta.confidence})`,
                  aiMeta,
                };
              } else if (aiMeta.needsHuman || aiMeta.confidence < minConf || (!aiRule && !decision.rule)) {
                decision = {
                  action: 'handoff',
                  reason: aiMeta.needsHuman ? 'ai_needs_human' : 'ai_low_confidence',
                  detail: `${aiMeta.reason} (conf:${aiMeta.confidence})`,
                  rule: (aiMeta.confidence >= 0.8 ? aiRule : null) || decision.rule || null,
                  aiMeta,
                };
              } else {
                decision = {
                  action: 'welcome',
                  rule: aiRule || decision.rule,
                  matchedSize: aiMeta.requestedSize || decision.matchedSize || null,
                  adSourceId: adReferral?.sourceId || decision.adSourceId || null,
                  questionMsgId: decision.questionMsgId || visibleCli[visibleCli.length - 1]?.id || null,
                  aiMeta,
                };
              }
            }
          } catch (aiErr) {
            aiMeta = { error: String(aiErr.message).slice(0, 120) };
            // On AI failure: keep deterministic welcome only if rules already matched cleanly; unmatched stays handoff.
          }
        }

        if (decision.action === 'skip') {
          summary.skipped++;
          continue;
        }

        if (decision.action === 'wait_debounce') {
          summary.waitingDebounce++;
          summary.decisions.push({ numericId: ticket.numericId, contact: ticket.contact?.name, action: 'wait_debounce' });
          if (db && (!dryRun || persistInDryRun)) {
            await db('zticket_lead_automation', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates',
              body: {
                ticket_id: ticket.id,
                numeric_id: ticket.numericId,
                whatsapp_id: Number(ticket.whatsappId),
                line_name: ticket.whatsapp?.name || null,
                contact_name: ticket.contact?.name || null,
                contact_number: ticket.contact?.number || null,
                state: 'pending_debounce',
                first_client_msg_at: firstCliAt,
                last_client_msg_at: lastCliAt,
                next_action_at: new Date(decision.waitUntilMs).toISOString(),
                updated_at: nowIso,
              },
            });
          }
          continue;
        }

        if (decision.action === 'handoff') {
          summary.handedOff++;
          if (decision.reason === 'mentions_locality' || decision.reason === 'ai_mentions_locality') summary.handedOffLocality++;
          const handoffTag = decision.rule?.tag_name || null;
          const rec = {
            numericId: ticket.numericId,
            contact: ticket.contact?.name,
            phone: ticket.contact?.number,
            action: 'handoff',
            reason: decision.reason,
            detail: decision.detail || null,
            tag: handoffTag,
            targetQueueId: config.sales_queue_id || null,
            autoAssign: Boolean(config.sales_queue_id),
            ai: aiMeta,
            cliText: visibleCli.map(m => m.body || '').join(' | ').slice(0, 140),
          };
          summary.decisions.push(rec);
          let assignedUserId = null;
          if (!dryRun) {
            if (handoffTag) {
              await zticket(env, `/tickets/${ticket.id}/tags`, {
                method: 'POST',
                body: { tagNames: [handoffTag] },
              }).catch(() => null);
            }
            const handed = await handoffToSales(env, ticket.id, config, shift);
            assignedUserId = handed.assignedUserId;
            rec.assignedUserId = assignedUserId;
            rec.autoAssigned = handed.autoAssigned;
          }
          if (db && (!dryRun || persistInDryRun)) {
            await db('zticket_lead_automation', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates',
              body: {
                ticket_id: ticket.id,
                numeric_id: ticket.numericId,
                whatsapp_id: Number(ticket.whatsappId),
                line_name: ticket.whatsapp?.name || null,
                contact_name: ticket.contact?.name || null,
                contact_number: ticket.contact?.number || null,
                state: dryRun ? 'dry_run_preview' : 'handed_off',
                rule_id: decision.rule?.id || null,
                product_key: decision.rule?.product_key || null,
                assigned_user_id: assignedUserId,
                handoff_reason: decision.reason,
                tag_applied: dryRun ? null : handoffTag,
                first_client_msg_at: firstCliAt,
                last_client_msg_at: lastCliAt,
                next_action_at: null,
                dry_run_plan: dryRun ? rec : null,
                updated_at: nowIso,
              },
            });
          }
          continue;
        }

        if (decision.action === 'generic_greeting') {
          const built = buildGenericGreetingMessage({ shift, quickMessages: qm.items });
          const closeAt = nowMs + Number(config.auto_close_delay_hours) * 3600000;
          const plan = {
            numericId: ticket.numericId,
            contact: ticket.contact?.name,
            phone: ticket.contact?.number,
            action: dryRun ? 'dry_run_generic_greeting' : 'generic_greeting',
            reason: decision.reason,
            shift: shift.mode,
            signedAs: shift.sellerName || 'Equipo Zono',
            botUserId: config.bot_user_id || null,
            botQueueId: config.bot_queue_id || null,
            source: built.source,
            msg1Preview: built.message1.body.slice(0, 140),
            autoClosePlannedAt: new Date(closeAt).toISOString(),
            ai: aiMeta,
            cliText: visibleCli.map(m => m.body || '').join(' | ').slice(0, 140),
          };
          summary.decisions.push(plan);
          summary.welcomed++;

          if (!dryRun) {
            const sent = await sendMessageWithAck(env, ticket.id, {
              body: built.message1.body,
              clientRequestId: `lead-auto-${ticket.numericId}-g1`,
            });
            const botIds = sent.id ? [sent.id] : [];
            if (config.bot_user_id || config.bot_queue_id) {
              const botPatch = { status: 'open' };
              if (config.bot_user_id) botPatch.userId = Number(config.bot_user_id);
              if (config.bot_queue_id) botPatch.queueId = Number(config.bot_queue_id);
              await patchTicketSafe(env, ticket.id, botPatch).catch(() => null);
            }
            if (db) {
              await db('zticket_lead_automation', {
                method: 'POST',
                prefer: 'resolution=merge-duplicates',
                body: {
                  ticket_id: ticket.id,
                  numeric_id: ticket.numericId,
                  whatsapp_id: Number(ticket.whatsappId),
                  line_name: ticket.whatsapp?.name || null,
                  contact_name: ticket.contact?.name || null,
                  contact_number: ticket.contact?.number || null,
                  state: 'welcomed',
                  rule_id: null,
                  product_key: 'generic_greeting',
                  matched_size: null,
                  ad_source_id: null,
                  signed_seller_name: shift.sellerName || 'Equipo Zono',
                  assigned_user_id: config.bot_user_id ? Number(config.bot_user_id) : null,
                  first_client_msg_at: firstCliAt,
                  last_client_msg_at: lastCliAt,
                  welcome_sent_at: nowIso,
                  next_action_at: new Date(closeAt).toISOString(),
                  bot_message_ids: botIds,
                  tag_applied: null,
                  updated_at: nowIso,
                },
              });
            }
          } else if (db && persistInDryRun) {
            await db('zticket_lead_automation', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates',
              body: {
                ticket_id: ticket.id,
                numeric_id: ticket.numericId,
                whatsapp_id: Number(ticket.whatsappId),
                line_name: ticket.whatsapp?.name || null,
                contact_name: ticket.contact?.name || null,
                contact_number: ticket.contact?.number || null,
                state: 'dry_run_preview',
                rule_id: null,
                product_key: 'generic_greeting',
                signed_seller_name: shift.sellerName || 'Equipo Zono',
                first_client_msg_at: firstCliAt,
                last_client_msg_at: lastCliAt,
                dry_run_plan: plan,
                updated_at: nowIso,
              },
            });
          }
          continue;
        }

        if (decision.action === 'welcome') {
          const built = buildWelcomeMessages({
            rule: decision.rule,
            matchedSize: decision.matchedSize,
            quotedMsgId: decision.questionMsgId || visibleCli[visibleCli.length - 1]?.id || null,
            shift,
            quickMessages: qm.items,
          });
          const insist1At = nextInsistWindow(nowMs + Number(config.insist1_delay_hours) * 3600000, config, ticket.numericId);
          const welcomeMsgs = built.messages || [built.message1, built.message2].filter(Boolean);
          const plan = {
            numericId: ticket.numericId,
            contact: ticket.contact?.name,
            phone: ticket.contact?.number,
            action: dryRun ? 'dry_run_welcome' : 'welcomed',
            ruleId: decision.rule.id,
            matchedSize: decision.matchedSize,
            messageCount: welcomeMsgs.length,
            shift: shift.mode,
            signedAs: shift.sellerName || 'Equipo Zono',
            botUserId: config.bot_user_id || null,
            botQueueId: config.bot_queue_id || null,
            tag: decision.rule.tag_name,
            source: built.source,
            msg2Source: built.msg2Source,
            msg1Preview: built.message1.body.slice(0, 140),
            msg1MediaPath: built.message1.mediaPath,
            msg2Preview: built.message2.body.slice(0, 140),
            msg3Preview: built.message3 ? built.message3.body.slice(0, 140) : null,
            insist1PlannedAt: new Date(insist1At).toISOString(),
            ai: aiMeta,
            cliText: visibleCli.map(m => m.body || '').join(' | ').slice(0, 140),
          };
          summary.decisions.push(plan);
          summary.welcomed++;

          if (!dryRun) {
            const botIds = [];
            for (let idx = 0; idx < welcomeMsgs.length; idx++) {
              const m = welcomeMsgs[idx];
              if (idx > 0) await sleep(2000);
              const payload = {
                body: m.body,
                clientRequestId: `lead-auto-${ticket.numericId}-w${idx + 1}`,
                ...(m.mediaPath ? { mediaPath: m.mediaPath, fileName: m.fileName } : {}),
                ...(m.quotedMsgId ? { quotedMsgId: m.quotedMsgId } : {}),
              };
              const sent = await sendMessageWithAck(env, ticket.id, payload);
              if (sent.id) botIds.push(sent.id);
            }
            if (decision.rule.tag_name) {
              await zticket(env, `/tickets/${ticket.id}/tags`, {
                method: 'POST',
                body: { tagNames: [decision.rule.tag_name] },
              }).catch(() => null);
            }
            if (config.bot_user_id || config.bot_queue_id) {
              const botPatch = { status: 'open' };
              if (config.bot_user_id) botPatch.userId = Number(config.bot_user_id);
              if (config.bot_queue_id) botPatch.queueId = Number(config.bot_queue_id);
              await patchTicketSafe(env, ticket.id, botPatch).catch(() => null);
            }
            if (db) {
              await db('zticket_lead_automation', {
                method: 'POST',
                prefer: 'resolution=merge-duplicates',
                body: {
                  ticket_id: ticket.id,
                  numeric_id: ticket.numericId,
                  whatsapp_id: Number(ticket.whatsappId),
                  line_name: ticket.whatsapp?.name || null,
                  contact_name: ticket.contact?.name || null,
                  contact_number: ticket.contact?.number || null,
                  state: 'welcomed',
                  rule_id: decision.rule.id,
                  product_key: decision.rule.product_key,
                  matched_size: decision.matchedSize,
                  ad_source_id: decision.adSourceId,
                  signed_seller_name: shift.sellerName || 'Equipo Zono',
                  assigned_user_id: config.bot_user_id ? Number(config.bot_user_id) : null,
                  first_client_msg_at: firstCliAt,
                  last_client_msg_at: lastCliAt,
                  welcome_sent_at: nowIso,
                  next_action_at: new Date(insist1At).toISOString(),
                  bot_message_ids: botIds,
                  tag_applied: decision.rule.tag_name,
                  updated_at: nowIso,
                },
              });
            }
          } else if (db && persistInDryRun) {
            await db('zticket_lead_automation', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates',
              body: {
                ticket_id: ticket.id,
                numeric_id: ticket.numericId,
                whatsapp_id: Number(ticket.whatsappId),
                line_name: ticket.whatsapp?.name || null,
                contact_name: ticket.contact?.name || null,
                contact_number: ticket.contact?.number || null,
                state: 'dry_run_preview',
                rule_id: decision.rule.id,
                product_key: decision.rule.product_key,
                matched_size: decision.matchedSize,
                signed_seller_name: shift.sellerName || 'Equipo Zono',
                first_client_msg_at: firstCliAt,
                last_client_msg_at: lastCliAt,
                dry_run_plan: plan,
                updated_at: nowIso,
              },
            });
          }
        }
      } catch (err) {
        summary.errors++;
        summary.decisions.push({ numericId: ticket.numericId, action: 'error', error: err.message });
      }
    }

    // 2. Process active follow-ups (welcomed -> insist1 -> insist2 -> silent auto_close)
    // Pass A: handle client replies, human interventions, and silent auto-closes immediately (never blocked by insistence queue).
    // Collect due insistencias into a strict FIFO queue so they NEVER overlap or burst.
    const activeFollowups = trackedRows.filter(r => ['welcomed', 'insist1_sent', 'insist2_sent'].includes(r.state));
    const dueInsistQueue = [];
    let lastInsistSentMs = 0;
    for (const r of trackedRows) {
      for (const ts of [r.insist1_sent_at, r.insist2_sent_at]) {
        const ms = ts ? Date.parse(ts) : 0;
        if (Number.isFinite(ms) && ms > lastInsistSentMs) lastInsistSentMs = ms;
      }
    }

    for (const row of activeFollowups) {
      try {
        const msgRes = await zticket(env, `/tickets/${row.ticket_id}/messages`);
        if (!msgRes.ok) continue;
        const messages = msgRes.result?.messages || [];
        const refSinceMs = Date.parse(row.insist2_sent_at || row.insist1_sent_at || row.welcome_sent_at || row.created_at);
        const live = inspectTrackedConversation({
          messages,
          botMessageIds: row.bot_message_ids || [],
          sinceMs: refSinceMs,
        });

        const shift = resolveShift(nowMs, config, usersList);
        if (live.status === 'client_replied') {
          summary.handedOff++;
          summary.handedOffReplied++;
          if (!dryRun) {
            const isManualFlow = row.product_key === 'manual_seller_insist1' || row.product_key === 'manual_seller_followup';
            const isManualOtherLine = isManualFlow && !(config.enabled_whatsapp_ids || [4]).includes(Number(row.whatsapp_id));
            let assignedUserId = row.assigned_user_id ?? null;
            if (isManualOtherLine) {
              // On non-bot lines ZTicket already reopens the ticket in Ventas; only route if stuck in bot_queue_id
              const liveTicketRes = await zticket(env, `/tickets/${row.ticket_id}`).catch(() => null);
              const liveTicket = liveTicketRes?.ok ? liveTicketRes.result : null;
              if (liveTicket && config.bot_queue_id && Number(liveTicket.queueId) === Number(config.bot_queue_id)) {
                const handed = await handoffToSales(env, row.ticket_id, config, shift);
                assignedUserId = handed.assignedUserId;
              } else if (liveTicket?.userId != null) {
                assignedUserId = Number(liveTicket.userId);
              }
            } else {
              const handed = await handoffToSales(env, row.ticket_id, config, shift);
              assignedUserId = handed.assignedUserId;
            }
            if (db) {
              await db(`zticket_lead_automation?ticket_id=eq.${encodeURIComponent(row.ticket_id)}`, {
                method: 'PATCH',
                body: { state: 'handed_off', assigned_user_id: assignedUserId, handoff_reason: 'lead_replied', next_action_at: null, updated_at: nowIso },
              });
            }
          }
          continue;
        }
        if (live.status === 'human_intervened') {
          if (!dryRun && db) {
            await db(`zticket_lead_automation?ticket_id=eq.${encodeURIComponent(row.ticket_id)}`, {
              method: 'PATCH',
              body: { state: 'skipped_manual', handoff_reason: 'human_intervened', next_action_at: null, updated_at: nowIso },
            });
          }
          continue;
        }

        const dueMs = row.next_action_at ? Date.parse(row.next_action_at) : Infinity;
        if (nowMs < dueMs) continue;

        if (row.state === 'insist2_sent' || (row.state === 'welcomed' && row.product_key === 'generic_greeting')) {
          summary.autoClosed++;
          if (!dryRun) {
            await patchTicketSafe(env, row.ticket_id, { status: 'closed' });
            if (config.auto_close_tag) {
              await zticket(env, `/tickets/${row.ticket_id}/tags`, {
                method: 'POST',
                body: { tagNames: [config.auto_close_tag] },
              }).catch(() => null);
            }
            if (db) {
              await db(`zticket_lead_automation?ticket_id=eq.${encodeURIComponent(row.ticket_id)}`, {
                method: 'PATCH',
                body: { state: 'auto_closed', closed_at: nowIso, next_action_at: null, updated_at: nowIso },
              });
            }
          }
        } else if (row.state === 'welcomed' || row.state === 'insist1_sent') {
          if (!isInsistBusinessHours(nowMs, config)) continue;
          dueInsistQueue.push({ row, dueMs, shift });
        }
      } catch (err) {
        summary.errors++;
        summary.decisions.push({ numericId: row.numeric_id, action: 'followup_error', error: err.message });
      }
    }

    // Pass B: Serialized FIFO insistence queue — enforces global cooldown (insist_min_spacing_seconds)
    // and per-cycle cap (insist_max_per_cycle, default 1 per 2-min cron) so insistencias queue cleanly one by one.
    dueInsistQueue.sort((a, b) => (a.dueMs - b.dueMs) || (Number(a.row.numeric_id) - Number(b.row.numeric_id)));
    const minSpacingMs = Math.max(15, Number(config.insist_min_spacing_seconds ?? 60)) * 1000;
    const maxPerCycle = Math.max(1, Number(config.insist_max_per_cycle ?? 1));
    let insistSentThisCycle = 0;

    for (const item of dueInsistQueue) {
      const { row, shift } = item;
      const currentMs = Number.isFinite(env._nowMs) ? env._nowMs : Date.now();
      const elapsedSinceLast = lastInsistSentMs ? (currentMs - lastInsistSentMs) : Infinity;
      if (insistSentThisCycle >= maxPerCycle || elapsedSinceLast < minSpacingMs) {
        summary.insistQueued++;
        summary.decisions.push({
          numericId: row.numeric_id,
          contact: row.contact_name,
          action: 'insist_queued',
          pendingStage: row.state === 'welcomed' ? 'insist1' : 'insist2',
        });
        continue;
      }

      try {
        const rule = rulesById.get(row.rule_id) || null;
        const sentAtMs = Number.isFinite(env._nowMs) ? env._nowMs : Date.now();
        const sentAtIso = new Date(sentAtMs).toISOString();
        if (row.state === 'welcomed') {
          const text = buildInsist1Message({
            numericId: row.numeric_id,
            shift,
            quickMessages: qm.items,
            signedSellerName: row.signed_seller_name,
            nowMs: sentAtMs,
          });
          const next2 = nextInsistWindow(sentAtMs + Number(config.insist2_delay_hours) * 3600000, config, row.numeric_id);
          summary.insist1Sent++;
          insistSentThisCycle++;
          lastInsistSentMs = sentAtMs;
          if (!dryRun) {
            const sent = await sendMessageWithAck(env, row.ticket_id, {
              body: text,
              keepClosed: config.close_on_insist1 !== false,
              clientRequestId: `lead-auto-${row.numeric_id}-i1-${Math.floor(Date.parse(row.welcome_sent_at || sentAtIso) / 1000)}`,
            });
            if (config.close_on_insist1 !== false && sent.status !== 'closed') {
              await patchTicketSafe(env, row.ticket_id, { status: 'closed' }).catch(() => null);
            }
            if (db) {
              await db(`zticket_lead_automation?ticket_id=eq.${encodeURIComponent(row.ticket_id)}`, {
                method: 'PATCH',
                body: {
                  state: 'insist1_sent',
                  ...(shift?.sellerName && /^equipo\s+zono$/i.test(String(row.signed_seller_name || '')) ? { signed_seller_name: shift.sellerName } : {}),
                  insist1_sent_at: sentAtIso,
                  next_action_at: new Date(next2).toISOString(),
                  bot_message_ids: [...(row.bot_message_ids || []), sent.id].filter(Boolean),
                  updated_at: sentAtIso,
                },
              });
            }
          }
        } else if (row.state === 'insist1_sent') {
          const isManual = row.product_key === 'manual_seller_insist1' || row.product_key === 'manual_seller_followup' || !rule;
          const i2 = buildInsist2Message({ rule, numericId: row.numeric_id, quickMessages: qm.items, manualMode: isManual });
          const closeAt = sentAtMs + Number(config.auto_close_delay_hours) * 3600000;
          summary.insist2Sent++;
          insistSentThisCycle++;
          lastInsistSentMs = sentAtMs;
          if (!dryRun) {
            const sent = await sendMessageWithAck(env, row.ticket_id, {
              body: i2.body,
              keepClosed: config.close_on_insist1 !== false,
              clientRequestId: `lead-auto-${row.numeric_id}-i2-${Math.floor(Date.parse(row.insist1_sent_at || sentAtIso) / 1000)}`,
              ...(i2.mediaPath ? { mediaPath: i2.mediaPath, fileName: i2.fileName } : {}),
            });
            if (config.close_on_insist1 !== false && sent.status !== 'closed') {
              await patchTicketSafe(env, row.ticket_id, { status: 'closed' }).catch(() => null);
            }
            if (db) {
              await db(`zticket_lead_automation?ticket_id=eq.${encodeURIComponent(row.ticket_id)}`, {
                method: 'PATCH',
                body: {
                  state: 'insist2_sent',
                  insist2_sent_at: sentAtIso,
                  next_action_at: new Date(closeAt).toISOString(),
                  bot_message_ids: [...(row.bot_message_ids || []), sent.id].filter(Boolean),
                  updated_at: sentAtIso,
                },
              });
            }
          }
        }
      } catch (err) {
        summary.errors++;
        summary.decisions.push({ numericId: row.numeric_id, action: 'followup_error', error: err.message });
      }
    }

    // 3. Pass C: Detect manual seller follow-ups across ALL active lines:
    //    C1) Seller already sent /Insistencia1 -> close if open, schedule /Insistencia2 (+8h).
    //    C2) Seller closed ticket early with tag `En seguimiento` (<3h since last reply) -> schedule /Insistencia1 (+3h, keepClosed) and then /Insistencia2 (+8h).
    if (config.manual_insist2_enabled !== false && config.manual_insist_from) {
      const manualFloorMs = Date.parse(config.manual_insist_from);
      const scanSinceMs = Math.max(Number.isFinite(manualFloorMs) ? manualFloorMs : nowMs, nowMs - 45 * 60000);
      const followupTagNorm = String(config.manual_followup_tag || 'En seguimiento').trim().toLowerCase();
      const recentManualCandidates = await fetchRecentTicketsAllLines(env, scanSinceMs, {
        statuses: ['closed', 'open'],
        maxPagesPerStatus: 2,
        maxItems: 35,
      });

      for (const ticket of recentManualCandidates) {
        const existing = trackedById.get(ticket.id);
        if (existing && ['welcomed', 'insist1_sent', 'insist2_sent'].includes(existing.state)) continue;
        try {
          const msgRes = await zticket(env, `/tickets/${ticket.id}/messages`);
          if (!msgRes.ok) continue;
          const visible = (msgRes.result?.messages || []).filter(m => !isSystemOrHiddenMessage(m));
          const lastMsg = visible[visible.length - 1];
          if (!lastMsg || !lastMsg.fromMe) continue;

          const lastMsgMs = Date.parse(lastMsg.createdAt);
          if (!Number.isFinite(lastMsgMs) || (Number.isFinite(manualFloorMs) && lastMsgMs < manualFloorMs)) continue;
          if ((existing?.bot_message_ids || []).includes(lastMsg.id)) continue;

          const isInsist1AlreadySent = matchesInsist1Message(lastMsg.body, qm.items);
          const ticketTags = [...(ticket.tags || []), ...(ticket.contact?.tags || [])]
            .map(t => String(t?.name || t || '').trim().toLowerCase());
          const hasDeferredFollowupTag = ticket.status === 'closed' && followupTagNorm && ticketTags.includes(followupTagNorm);

          if (!isInsist1AlreadySent && !hasDeferredFollowupTag) continue;

          if (isInsist1AlreadySent) {
            const next2 = nextInsistWindow(lastMsgMs + Number(config.insist2_delay_hours) * 3600000, config, ticket.numericId);
            summary.manualInsist1Tracked++;
            summary.decisions.push({
              numericId: ticket.numericId,
              contact: ticket.contact?.name,
              action: 'manual_insist1_tracked',
              wasOpen: ticket.status === 'open',
              insist2PlannedAt: new Date(next2).toISOString(),
            });

            if (!dryRun) {
              if (ticket.status === 'open' && config.close_on_insist1 !== false) {
                await patchTicketSafe(env, ticket.id, { status: 'closed' }).catch(() => null);
              }
              if (db) {
                await db('zticket_lead_automation', {
                  method: 'POST',
                  prefer: 'resolution=merge-duplicates',
                  body: {
                    ticket_id: ticket.id,
                    numeric_id: ticket.numericId,
                    whatsapp_id: Number(ticket.whatsappId),
                    line_name: ticket.whatsapp?.name || null,
                    contact_name: ticket.contact?.name || null,
                    contact_number: ticket.contact?.number || null,
                    state: 'insist1_sent',
                    rule_id: null,
                    product_key: 'manual_seller_insist1',
                    assigned_user_id: ticket.userId ? Number(ticket.userId) : null,
                    handoff_reason: null,
                    insist1_sent_at: lastMsg.createdAt,
                    insist2_sent_at: null,
                    closed_at: null,
                    next_action_at: new Date(next2).toISOString(),
                    bot_message_ids: [...(existing?.bot_message_ids || []), lastMsg.id].filter(Boolean),
                    updated_at: nowIso,
                  },
                });
              }
            }
          } else if (hasDeferredFollowupTag) {
            const next1 = nextInsistWindow(lastMsgMs + Number(config.insist1_delay_hours) * 3600000, config, ticket.numericId);
            summary.manualFollowupQueued++;
            summary.decisions.push({
              numericId: ticket.numericId,
              contact: ticket.contact?.name,
              action: 'manual_followup_queued',
              insist1PlannedAt: new Date(next1).toISOString(),
            });

            if (!dryRun && db) {
              await db('zticket_lead_automation', {
                method: 'POST',
                prefer: 'resolution=merge-duplicates',
                body: {
                  ticket_id: ticket.id,
                  numeric_id: ticket.numericId,
                  whatsapp_id: Number(ticket.whatsappId),
                  line_name: ticket.whatsapp?.name || null,
                  contact_name: ticket.contact?.name || null,
                  contact_number: ticket.contact?.number || null,
                  state: 'welcomed',
                  rule_id: null,
                  product_key: 'manual_seller_followup',
                  assigned_user_id: ticket.userId ? Number(ticket.userId) : null,
                  handoff_reason: null,
                  welcome_sent_at: lastMsg.createdAt,
                  insist1_sent_at: null,
                  insist2_sent_at: null,
                  closed_at: null,
                  next_action_at: new Date(next1).toISOString(),
                  bot_message_ids: [...(existing?.bot_message_ids || []), lastMsg.id].filter(Boolean),
                  updated_at: nowIso,
                },
              });
            }
          }
        } catch (err) {
          summary.errors++;
          summary.decisions.push({ numericId: ticket.numericId, action: 'manual_insist1_error', error: err.message });
        }
      }
    }

    if (db && runId) {
      await db(`zticket_lead_runs?id=eq.${encodeURIComponent(runId)}`, {
        method: 'PATCH',
        body: { status: 'completed', finished_at: new Date().toISOString(), summary },
      });
    }
    return summary;
  } catch (err) {
    if (db && runId) {
      await db(`zticket_lead_runs?id=eq.${encodeURIComponent(runId)}`, {
        method: 'PATCH',
        body: { status: 'failed', finished_at: new Date().toISOString(), last_error: String(err.message).slice(0, 300) },
      }).catch(() => null);
    }
    throw err;
  }
}

export default {
  async scheduled(_event, env) {
    await runCycle(env, { includeOpenInDryRun: true });
  },
  async fetch(request, env) {
    if (!env.CONTROL_TOKEN || request.headers.get('Authorization') !== 'Bearer ' + env.CONTROL_TOKEN) {
      return new Response(null, { status: 404 });
    }
    const url = new URL(request.url);
    try {
      if (url.pathname === '/status' && request.method === 'GET') {
        const db = createDb(env);
        const [config, rules, runs, recent] = await Promise.all([
          db('zticket_lead_config?id=eq.true'),
          db('zticket_lead_rules?order=priority.asc'),
          db('zticket_lead_runs?order=started_at.desc&limit=10'),
          db('zticket_lead_automation?order=updated_at.desc&limit=20'),
        ]);
        return Response.json({ config: config?.[0] || null, rules, runs, recent });
      }
      if (url.pathname === '/preview' && request.method === 'POST') {
        const includeOpen = url.searchParams.get('includeOpen') === 'true';
        return Response.json(await runCycle(env, { dryRunOverride: true, includeOpenInDryRun: includeOpen, persistInDryRun: false }));
      }
      if (url.pathname === '/run' && request.method === 'POST') {
        return Response.json(await runCycle(env));
      }
      if (url.pathname === '/report' && request.method === 'POST') {
        const summary = await runCycle(env, { dryRunOverride: true, persistInDryRun: false });
        const text = formatDailyReport(summary);
        if (env.TELEGRAM_TOKEN && url.searchParams.get('send') === 'true') {
          await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: REPORT_GROUP, text, link_preview_options: { is_disabled: true } }),
          });
        }
        return Response.json({ text, summary });
      }
    } catch (err) {
      return Response.json({ error: err.message }, { status: 500 });
    }
    return new Response(null, { status: 404 });
  },
};
