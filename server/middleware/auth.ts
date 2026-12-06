import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db, writeAuditLog } from '../db/database';
import { evaluateAccess, type AccessActor, type AccessContext, type PermissionAction } from '../core/rbac';
import type { UserRole } from '../../src/types/medvault';

export const JWT_SECRET = process.env.JWT_SECRET || 'medvault-dev-jwt-secret-change-in-production';

export interface AuthenticatedRequest extends Request {
  actor?: AccessActor & {
    name: string;
    email: string;
    tokenId: string;
  };
}

export function signAuthToken(payload: {
  userId: number;
  role: UserRole;
  tokenId: string;
}): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });
}

export function authenticateOptional(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const rawToken = header?.startsWith('Bearer ') ? header.slice(7) : queryToken;

  if (!rawToken) {
    next();
    return;
  }

  try {
    const decoded = jwt.verify(rawToken, JWT_SECRET) as { userId: number; role: UserRole; tokenId: string };
    const session = db
      .prepare('SELECT revoked, expires_at FROM user_sessions WHERE token_id = ?')
      .get(decoded.tokenId) as { revoked: number; expires_at: string } | undefined;

    if (!session || session.revoked === 1 || Date.parse(session.expires_at) < Date.now()) {
      next();
      return;
    }

    const user = db
      .prepare('SELECT id, name, email, role, status, hospital_id FROM users WHERE id = ?')
      .get(decoded.userId) as
      | { id: number; name: string; email: string; role: UserRole; status: string; hospital_id: number | null }
      | undefined;

    if (!user || user.status !== 'active') {
      next();
      return;
    }

    const pat = db.prepare('SELECT id FROM patients WHERE user_id = ?').get(user.id) as { id: number } | undefined;
    const doc = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id) as { id: number } | undefined;

    req.actor = {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      hospitalId: user.hospital_id,
      patientId: pat?.id ?? null,
      doctorId: doc?.id ?? null,
      tokenId: decoded.tokenId,
    };
  } catch {
    // Ignore invalid optional token
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  authenticateOptional(req, res, () => {
    if (!req.actor) {
      res.status(401).json({ error: 'Authentication required or session expired' });
      return;
    }
    next();
  });
}

export function enforcePermission(
  action: PermissionAction,
  contextResolver?: (req: AuthenticatedRequest) => Partial<AccessContext>
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.actor) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const extra = contextResolver ? contextResolver(req) : {};
    const decision = evaluateAccess(req.actor, { action, ...extra });

    if (!decision.allowed) {
      writeAuditLog({
        actorId: req.actor.userId,
        actorName: req.actor.name,
        actorRole: req.actor.role,
        patientId: extra.targetPatientId ?? null,
        hospitalId: extra.targetHospitalId ?? req.actor.hospitalId ?? null,
        action: `DENIED:${action}`,
        resourceType: 'access_control',
        resourceId: req.originalUrl,
        status: 'denied',
        details: decision.reason,
        ipAddress: req.ip,
      });
      res.status(403).json({ error: decision.reason });
      return;
    }

    next();
  };
}
