import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ActorRole, DemoUser } from '../../shared/types.ts';
import { db } from '../database/db.ts';

const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthenticatedRequest extends Request {
  user?: DemoUser;
}

export function signAuthToken(user: DemoUser): string {
  const payload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    venueId: user.venueId,
    exp: Date.now() + 12 * 3600 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): { sub: string; email: string; role: ActorRole; tenantId: string; venueId?: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub: string;
      email: string;
      role: ActorRole;
      tenantId: string;
      venueId?: string;
      exp: number;
    };
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function loadUserById(userId: string): DemoUser | null {
  const row = db
    .prepare(`SELECT id, email, name, first_name, role, organization, tenant_id, venue_id, verified, sms_opt_in FROM users WHERE id = ?`)
    .get(userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    firstName: String(row.first_name),
    role: String(row.role) as ActorRole,
    organization: String(row.organization),
    tenantId: String(row.tenant_id),
    venueId: row.venue_id ? String(row.venue_id) : undefined,
    verified: Boolean(row.verified),
    smsOptIn: Boolean(row.sms_opt_in),
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'unauthorized', message: 'Missing Bearer authorization token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const claims = verifyAuthToken(token);
  if (!claims) {
    res.status(401).json({ error: 'unauthorized', message: 'Invalid or expired session token.' });
    return;
  }
  const user = loadUserById(claims.sub);
  if (!user) {
    res.status(401).json({ error: 'unauthorized', message: 'User account no longer exists.' });
    return;
  }
  req.user = user;
  next();
}

export function requireRoles(allowed: ActorRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'admin' || req.user.role === 'squeez_ops' || allowed.includes(req.user.role)) {
      next();
      return;
    }
    res.status(403).json({
      error: 'forbidden',
      message: `Role '${req.user.role}' is not permitted for this action.`,
    });
  };
}

export function isVenueRole(role: ActorRole): boolean {
  return role === 'venue_sales' || role === 'venue_gm' || role === 'venue_coordinator' || role === 'venue_finance' || role === 'parent_operator';
}

export function isOrganizerRole(role: ActorRole): boolean {
  return role === 'organizer' || role === 'organizer_approver';
}
