import { PrismaClient, RoleName } from '@prisma/client';

const prisma = new PrismaClient();

try {
  await prisma.role.upsert({
    where: { name: RoleName.ADMIN },
    update: {},
    create: { name: RoleName.ADMIN },
  });
  await prisma.role.upsert({
    where: { name: RoleName.CASHIER },
    update: {},
    create: { name: RoleName.CASHIER },
  });
} finally {
  await prisma.$disconnect();
}
