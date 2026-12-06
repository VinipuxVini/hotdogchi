import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, RoleName, User } from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { BootstrapAdminDto } from './dto/bootstrap-admin.dto.js';
import { LoginDto } from './dto/login.dto.js';
import type { AuthenticatedUser } from './auth.types.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async bootstrapAdmin(
    suppliedSecret: string,
    dto: BootstrapAdminDto,
  ): Promise<{ id: string; email: string; name: string; role: RoleName }> {
    const expectedSecret =
      this.config.getOrThrow<string>('BOOTSTRAP_ADMIN_SECRET');
    if (!this.secretsMatch(suppliedSecret, expectedSecret)) {
      throw new UnauthorizedException('Invalid bootstrap credentials');
    }

    const passwordHash = await hash(dto.password, 12);
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          const adminRole = await transaction.role.findUnique({
            where: { name: RoleName.ADMIN },
          });
          if (!adminRole) {
            throw new InternalServerErrorException(
              'System roles have not been initialized',
            );
          }

          const existingAdmin = await transaction.user.findFirst({
            where: { roleId: adminRole.id },
            select: { id: true },
          });
          if (existingAdmin) {
            throw new ConflictException(
              'Initial administrator setup is already complete',
            );
          }

          const user = await transaction.user.create({
            data: {
              name: dto.name.trim(),
              email: dto.email.toLowerCase(),
              passwordHash,
              roleId: adminRole.id,
            },
            select: { id: true, email: true, name: true, role: true },
          });
          await transaction.auditLog.create({
            data: {
              actorId: user.id,
              action: 'ADMIN_BOOTSTRAPPED',
              entityType: 'User',
              entityId: user.id,
              afterData: { email: user.email, role: user.role.name },
            },
          });
          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role.name,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2002' || error.code === 'P2034')
      ) {
        throw new ConflictException(
          'Initial administrator setup could not be completed',
        );
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<{
    accessToken: string;
    user: { id: string; email: string; name: string; role: RoleName };
  }> {
    const email = dto.email.toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });
    if (
      !user ||
      !user.active ||
      !(await compare(dto.password, user.passwordHash))
    ) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const sessionId = randomUUID();
    const ttlSeconds = this.config.getOrThrow<number>('JWT_TTL_SECONDS');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role.name },
      { jwtid: sessionId },
    );

    await this.prisma.$transaction([
      this.prisma.authSession.create({
        data: { id: sessionId, userId: user.id, expiresAt },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'LOGIN',
          entityType: 'User',
          entityId: user.id,
          afterData: { sessionId },
        },
      }),
    ]);

    return {
      accessToken,
      user: this.safeUser(user),
    };
  }

  async logout(user: AuthenticatedUser): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.authSession.updateMany({
        where: { id: user.sessionId, userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'LOGOUT',
          entityType: 'User',
          entityId: user.id,
          afterData: { sessionId: user.sessionId },
        },
      }),
    ]);
  }

  private secretsMatch(supplied: string, expected: string): boolean {
    const suppliedBuffer = Buffer.from(supplied);
    const expectedBuffer = Buffer.from(expected);
    return (
      suppliedBuffer.length === expectedBuffer.length &&
      timingSafeEqual(suppliedBuffer, expectedBuffer)
    );
  }

  private safeUser(
    user: User & { role: { name: RoleName } },
  ): { id: string; email: string; name: string; role: RoleName } {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role.name,
    };
  }
}
