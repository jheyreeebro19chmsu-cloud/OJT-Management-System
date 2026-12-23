import { randomUUID } from 'node:crypto';
import { attendanceAccess } from './dtrAccess.js';

const fileId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const allowedTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword']);
const cookie = '__Secure-ojt-preview';
const cookieFlags = '; Path=/api/documents; Secure; HttpOnly; SameSite=Strict';

export function privateObject(owner, id) {
  if (!fileId.test(owner) || !fileId.test(id)) return null;
  return 'submissions/' + owner + '/' + id;
}

// Browser image and PDF previews cannot set Authorization. Only this read path
// accepts the short-lived session cookie. Writes always require a bearer token.
export async function privateFile(req, res, query, storage, send) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (query.action === 'preview-session' && req.method === 'POST') {
    const token = /^Bearer ([a-zA-Z0-9_.-]+)$/.exec(req.headers.authorization || '')?.[1];
    res.setHeader('Set-Cookie', cookie + '=' + (token || '') + cookieFlags + '; Max-Age=' + (token ? 3600 : 0));
    return send(res, 200, { success: true });
  }
  const viewing = req.method === 'GET' && query.action === 'private-file';
  let authorization = req.headers.authorization;
  if (viewing && !authorization) {
    const token = req.headers.cookie?.split(/; */).find(x => x.startsWith(cookie + '='))?.slice(cookie.length + 1);
    if (token) authorization = 'Bearer ' + token;
  }
  const access = await attendanceAccess({ headers: { authorization } });
  if (!access) return send(res, 401, { error: 'Sign in required' });
  if (viewing) {
    const path = privateObject(query.owner, query.file);
    if (!path || !access.readable.has(query.owner)) return send(res, 403, { error: 'Access denied' });
    const file = await storage.download(path);
    if (!file) return send(res, 404, { error: 'Document unavailable' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const type = file.type?.split(';')[0];
    res.setHeader('Content-Type', allowedTypes.has(type) ? type : 'application/octet-stream');
    res.setHeader('Content-Disposition', type === 'application/pdf' || type?.startsWith('image/') ? 'inline' : 'attachment');
    res.statusCode = 200;
    return res.end(Buffer.from(await file.arrayBuffer()));
  }
  if (req.method !== 'POST' || query.action !== 'private-upload') return send(res, 405, { error: 'Method not allowed' });
  const owner = access.profiles.find(p => p.writable && [p.profile_id, p.staff_code].includes(query.owner))?.profile_id;
  if (!owner) return send(res, 403, { error: 'Upload denied' });
  const id = randomUUID();
  const path = privateObject(owner, id);
  if (!path) return send(res, 400, { error: 'Invalid owner' });
  const result = await storage.authorize(path, req);
  return send(res, 200, { ...result, file: id, owner });
}
