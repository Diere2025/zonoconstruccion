import { WorkflowEntrypoint } from 'cloudflare:workers';
import worker, { run } from './index.mjs';

export class CooperPosventa extends WorkflowEntrypoint {
  async run(event, step) {
    const window = event.payload;
    const results = await run(this.env, window, step);
    const fresh = results.filter(result => !result.skipped);
    console.log(JSON.stringify({ window, processed: fresh.length, skipped: results.length - fresh.length, results: fresh }));
    if (fresh.some(result => ['review', 'sending'].includes(result.state))) {
      throw Error('Posventa Cooper con pedidos pendientes de revisión');
    }
    return { processed: fresh.length, skipped: results.length - fresh.length };
  }
}

export default worker;
