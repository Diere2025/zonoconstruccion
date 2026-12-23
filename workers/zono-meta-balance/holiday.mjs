import { zonoAccounts } from '../../src/lib/metaZonoBalance.mjs';

const pauseAt = Date.parse('2026-12-24T16:00:00-03:00');
const resumeAt = Date.parse('2026-12-26T06:00:00-03:00');
const retryUntil = resumeAt + 6 * 3600000;
const minute = 60000;

async function graph(token, path, params = {}, status) {
  const url = new URL('https://graph.facebook.com/v24.0/' + path);
  url.search = new URLSearchParams(params);
  const options = {
    redirect: 'manual', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + token },
  };
  if (status) {
    options.method = 'POST';
    options.body = new URLSearchParams({ status });
  }
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok || body.error || (status && !body.success)) {
    throw new Error('Meta HTTP ' + response.status + ' code ' + (body.error?.code || 0));
  }
  return body;
}

async function list(token, path, params) {
  const rows = [];
  let after;
  do {
    const page = await graph(token, path, { ...params, limit: 200, ...(after ? { after } : {}) });
    rows.push(...page.data);
    if (!page.paging?.next) break;
    const next = page.paging.cursors?.after;
    if (!next || next === after) throw Error('Meta pagination');
    after = next;
  } while (after);
  return rows;
}

function active(token, account) {
  return list(token, account + '/campaigns', {
    fields: 'id,status', effective_status: '["ACTIVE"]',
  });
}

// Only reachable from the internal Durable Object binding. Never expose a manual status toggle.
export async function armHoliday(storage, token, account) {
  if (!zonoAccounts.some(a => a.id === account) || Date.now() >= pauseAt) throw Error('Invalid alarm');
  if (!token) throw Error('Missing Meta connection');
  const previous = await storage.get('holidayAccount');
  if (previous && previous !== account) throw Error('Wrong account');
  if (!previous) await storage.put('holidayAccount', account);
  if (await storage.getAlarm() !== pauseAt) await storage.setAlarm(pauseAt);
  const [access, permissions, campaigns, rules] = await Promise.all([
    graph(token, account, { fields: 'account_status,user_tasks,timezone_name' }).catch(e => ({ error: e.message })),
    graph(token, 'me/permissions').catch(e => ({ error: e.message })),
    list(token, account + '/campaigns', { fields: 'status,name', effective_status: '["ACTIVE","PAUSED"]' }).catch(e => e.message),
    list(token, account + '/adrules_library', { fields: 'status,execution_spec,schedule_spec,evaluation_spec' }).catch(e => e.message),
  ]);
  return {
    account, alarm: await storage.getAlarm(), access,
    manage: permissions.data?.some(p => p.permission === 'ads_management' && p.status === 'granted') ?? permissions.error,
    campaigns: Array.isArray(campaigns) ? campaigns.reduce((counts, c) => {
      const key = c.status + (/estado:on/i.test(c.name) ? '_tagged' : '_other');
      counts[key] = (counts[key] || 0) + 1;
      return counts;
    }, {}) : campaigns,
    rules: Array.isArray(rules) ? rules.filter(r => r.status === 'ENABLED').map(r => [
      r.execution_spec?.execution_type, r.schedule_spec?.schedule?.map(s => [s.days, s.start_minute, s.end_minute]),
      r.evaluation_spec?.filters?.filter(f => ['current_time','campaign_group_name','name','updated_time'].includes(f.field.toLowerCase())),
    ]) : rules,
  };
}

async function holdMorningRule(storage, token, account) {
  if (await storage.get('heldRule')) return;
  const rules = await list(token, account + '/adrules_library', { fields: 'id,status,execution_spec,schedule_spec' });
  const morning = rules.filter(r => r.status === 'ENABLED' && r.execution_spec?.execution_type === 'UNPAUSE'
    && r.schedule_spec?.schedule?.some(s => s.start_minute === 330 && s.days.some(d => d === 5 || d === 6)));
  if (morning.length !== 1 || !/^\d+$/.test(morning[0].id)) return;
  const id = morning[0].id;
  await graph(token, id, {}, 'DISABLED');
  await storage.put('heldRule', id);
}

export async function runHoliday(storage, token) {
  const account = await storage.get('holidayAccount');
  const now = Date.now();
  if (!zonoAccounts.some(a => a.id === account) || now >= retryUntil || await storage.get('completed')) return;
  if (now < pauseAt) return storage.setAlarm(pauseAt);

  // Book the next check before contacting Meta so a network outage cannot lose the restart.
  const pausing = now < resumeAt;
  await storage.setAlarm(pausing ? Math.min(now + 5 * minute, resumeAt) : now + minute);
  if (pausing && !await storage.get('canManage')) {
    const permissions = await graph(token, 'me/permissions');
    if (!permissions.data?.some(p => p.permission === 'ads_management' && p.status === 'granted')) {
      console.warn('ZONO holiday: missing ads_management', account);
      return;
    }
    await storage.put('canManage', true);
  }
  if (pausing && now < resumeAt - 30 * minute) {
    try { await holdMorningRule(storage, token, account); }
    catch (e) { console.error('ZONO holiday: morning rule', account, e.message); }
  }
  if (!pausing) {
    const rule = await storage.get('heldRule');
    if (rule) {
      try {
        await graph(token, rule, {}, 'ENABLED');
        await storage.delete('heldRule');
      } catch (e) { console.error('ZONO holiday: restore rule', account, e.message); }
    }
  }
  const targets = pausing
    ? (await active(token, account)).filter(c => c.status === 'ACTIVE').map(c => c.id)
    : [...(await storage.list({ prefix: 'paused:' })).values()];
  let failures = 0;
  for (let i = 0; i < targets.length; i += 4) {
    await Promise.all(targets.slice(i, i + 4).map(async id => {
      if (!/^\d+$/.test(id)) throw Error('Invalid campaign');
      const key = 'paused:' + id;
      try {
        if (pausing) {
          if (Date.now() >= resumeAt - 16000) return;
          await graph(token, id, {}, 'PAUSED');
          await storage.put(key, id);
        } else {
          const campaign = await graph(token, id, { fields: 'account_id,status,stop_time' });
          if ('act_' + campaign.account_id !== account) throw Error('Wrong account');
          if (campaign.status === 'PAUSED' && (!campaign.stop_time || Date.parse(campaign.stop_time) > Date.now())) {
            await graph(token, id, {}, 'ACTIVE');
          }
          await storage.delete(key);
        }
      } catch (e) {
        failures++;
        console.error('ZONO holiday', account, id, e.message);
      }
    }));
  }
  if (pausing && failures) await storage.setAlarm(Math.min(Date.now() + minute, resumeAt));
  if (!pausing && !failures && !await storage.get('heldRule')) {
    await storage.put('completed', true);
    await storage.deleteAlarm();
  }
  console.log('ZONO holiday', { account, pausing, count: targets.length, failures });
}
