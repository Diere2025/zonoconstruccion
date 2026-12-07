// Temporary production build check. Only the access decision goes to the private build log.
async function check() {
  if (process.env.CF_PAGES_BRANCH !== 'feature/erp-modular') return;
  const token = process.env.META_ZONO_ACCESS_TOKEN;
  if (!token) {
    console.log('ZONO_READ_CHECK missing_build_binding');
    return;
  }
  const graph = 'https://graph.facebook.com/v24.0/';
  async function read(path, params) {
    const url = new URL(path, graph);
    url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    const body = await response.json();
    return { body, status: response.status };
  }
  const [insights, control, metadata] = await Promise.all([
    read('act_1934234843933167/insights', { fields: 'spend', date_preset: 'yesterday' }),
    read('act_2361501517627802/insights', { fields: 'spend', date_preset: 'yesterday' }),
    read('debug_token', { input_token: token }),
  ]);
  const decision = ({ body, status }) => ({
    status,
    readable: status === 200 && Array.isArray(body.data),
    code: Number(body.error?.code) || null,
    subcode: Number(body.error?.error_subcode) || null,
  });
  const meta = metadata.body.data;
  console.log('ZONO_READ_CHECK ' + JSON.stringify({
    target: decision(insights), control: decision(control),
    type: ['USER', 'SYSTEM_USER', 'APP', 'PAGE'].includes(meta?.type) ? meta.type : null,
    app: /^\d+$/.test(meta?.app_id) ? meta.app_id : null,
    adsRead: meta?.scopes?.includes('ads_read') ?? null,
  }));
}
check().catch(() => console.log('ZONO_READ_CHECK request_failed'));
