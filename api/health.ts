import type { ServerlessReq, ServerlessRes } from './_lib/shared.js';
import { sendJson } from './_lib/shared.js';

export default function handler(_req: ServerlessReq, res: ServerlessRes): void {
  sendJson(res, 200, { ok: true, runtime: 'vercel-serverless' });
}
