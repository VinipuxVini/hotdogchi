import type { RoleName } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: RoleName;
  sessionId: string;
}

export interface JwtPayload {
  sub: string;
  jti: string;
}
