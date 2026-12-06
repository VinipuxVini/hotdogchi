import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleName } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { Roles } from '../src/auth/roles.decorator.js';

class ProtectedController {
  @Roles(RoleName.ADMIN)
  handle(): void {}
}

function createContext(role?: RoleName): ExecutionContext {
  const controller = new ProtectedController();
  const request = role ? { user: { role } } : {};
  return {
    getClass: () => ProtectedController,
    getHandler: () => controller.handle,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => undefined,
      getNext: () => undefined,
    }),
  } as ExecutionContext;
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows the configured administrator role', () => {
    expect(guard.canActivate(createContext(RoleName.ADMIN))).toBe(true);
  });

  it('denies a cashier on an administrator-only route', () => {
    expect(() => guard.canActivate(createContext(RoleName.CASHIER))).toThrow(
      ForbiddenException,
    );
  });

  it('denies an unauthenticated request on a role-protected route', () => {
    expect(() => guard.canActivate(createContext())).toThrow(
      ForbiddenException,
    );
  });
});
