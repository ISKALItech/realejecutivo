import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { hashPassword } from '../src/auth/password';

const prisma = new PrismaClient();

async function main() {
  const [, , rawUsername, rawRole, rawName] = process.argv;
  const username = rawUsername?.trim().toLowerCase();
  const name = rawName?.trim();
  if (!username || !/^[a-z0-9][a-z0-9._-]{2,79}$/.test(username))
    throw new Error('Usuario inválido. Usa de 3 a 80 caracteres.');
  if (!name || name.length > 150)
    throw new Error('Escribe el nombre de la persona (hasta 150 caracteres).');
  if (!Object.values(UserRole).includes(rawRole as UserRole))
    throw new Error('Indica un rol válido para la cuenta.');
  if (process.stdin.isTTY)
    throw new Error('Proporciona la contraseña por entrada estándar sin eco.');

  const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  if (password.length < 16 || password.length > 128 || !password.trim())
    throw new Error('La contraseña debe tener entre 16 y 128 caracteres.');

  try {
    await prisma.user.create({
      data: {
        username,
        name,
        role: rawRole as UserRole,
        passwordHash: await hashPassword(password),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      throw new Error('Ese usuario ya existe. Su cuenta no se modificó.');
    throw new Error('No se pudo crear la cuenta. Verifica la conexión y las migraciones.');
  }
  console.log(`Cuenta creada para ${username} (${rawRole}).`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Error al crear la cuenta.');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
