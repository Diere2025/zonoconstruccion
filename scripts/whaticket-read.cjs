// Run with: node --use-system-ca --env-file=.env.local scripts/whaticket-read.cjs
// Read-only access: tokens remain in the environment and are never logged.
const WHATICKET_API_BASE = 'https://api.whaticket.com/api/v1';

async function readWhaticket(endpoint, params = {}) {
  const token = process.env.WHATICKET_AUDIT_TOKEN;
  if (!token) throw new Error('Falta WHATICKET_AUDIT_TOKEN en .env.local.');
  if (!endpoint.startsWith('/') || endpoint.startsWith('//')) throw new Error('Ruta API inválida.');
  const url = new URL(WHATICKET_API_BASE + endpoint);
  if (url.origin !== 'https://api.whaticket.com' || !url.pathname.startsWith('/api/v1/')) throw new Error('Destino API inválido.');
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Whaticket HTTP ${response.status}`);
  return response.json();
}

async function readZticket(endpoint, params = {}) {
  const token = process.env.ZTICKET_INTEGRATION_TOKEN;
  if (!token) throw new Error('Falta ZTICKET_INTEGRATION_TOKEN en .env.local.');
  if (!endpoint.startsWith('/') || endpoint.startsWith('//')) throw new Error('Ruta API inválida.');
  const base = String(process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
  const baseUrl = new URL(base);
  const url = new URL(base + '/integration/v1' + endpoint);
  if (url.origin !== baseUrl.origin || !url.pathname.startsWith('/integration/v1/')) throw new Error('Destino API ZTicket inválido.');
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`ZTicket HTTP ${response.status}`);
  return response.json();
}

module.exports = { readWhaticket, readZticket };
if (require.main === module) {
  Promise.all([
    readWhaticket('/tickets', { showAll: true }).then(data => ({ connected: true, receivedTickets: data.tickets?.length || 0 })),
    process.env.ZTICKET_INTEGRATION_TOKEN
      ? readZticket('/health').then(data => ({ connected: Boolean(data.ok), activeLines: data.activeWhatsapps?.length || 0 }))
      : Promise.resolve({ connected: false, reason: 'ZTICKET_INTEGRATION_TOKEN not set' }),
  ]).then(([whaticket, zticket]) => {
    console.log(JSON.stringify({ whaticket, zticket }));
  }).catch(error => {
    console.error(error.cause?.code || error.message);
    process.exitCode = 1;
  });
}
