/**
 * Lightweight Vercel Serverless Function health endpoint for deployments
 * inspecting /api/health without a dedicated Express server.
 *
 * @param {import('http').IncomingMessage} _req
 * @param {import('http').ServerResponse} res
 */
export default function handler(_req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.end(JSON.stringify({ ok: true, platform: 'vercel-static-plus-firebase' }));
}
