import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Please sign in with Google first.' });
    return;
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token.' });
  }
};

const DEFAULT_OWNER_EMAIL = 'bhanuprakashpakanati@gmail.com';

export const requireOwner = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const allowedOwner = (process.env.OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  const callerEmail = String(req.user?.email || '').trim().toLowerCase();
  const isVerified = req.user?.email_verified !== false;

  if (!callerEmail || !isVerified || callerEmail !== allowedOwner) {
    res.status(403).json({
      error: 'Restricted: Only the platform owner account is authorized for this data action.',
    });
    return;
  }
  next();
};

