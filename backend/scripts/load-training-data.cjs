const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { hashPassword } = require('../dist/auth/password');
const { dateToday } = require('@real-ejecutivo/domain');

const profiles = [
  { username: 'taller', name: 'Taller', role: 'LEAD_MECHANIC' },
  { username: 'almacen', name: 'Almacén', role: 'WAREHOUSE_CLERK' },
  { username: 'chofer', name: 'Chofer', role: 'DRIVER' },
];
const vehicles = [
  { fleetNumber: 'DEMO-BUS-01', type: 'bus', brand: 'Volvo', model: '9800', year: 2022, plate: 'DEMO-B01', vin: 'TEST0000000000001', odometer: 128400, note: 'Unidad ficticia para capacitación' },
  { fleetNumber: 'DEMO-SPR-01', type: 'truck', brand: 'Mercedes-Benz', model: 'Sprinter', year: 2024, plate: 'DEMO-S01', vin: 'TEST0000000000002', odometer: 46200, note: 'Unidad ficticia para capacitación' },
];
const products = [
  { sku: 'DEMO-FIL-01', name: 'Filtro de aceite de prueba', unit: 'pza', location: 'Pasillo 1, estante A', quantity: 10, unitCost: 280 },
  { sku: 'DEMO-ACE-01', name: 'Aceite 15W-40 de prueba', unit: 'L', location: 'Pasillo 1, estante B', quantity: 24, unitCost: 115 },
  { sku: 'DEMO-PUE-01', name: 'Mecanismo de puerta de prueba', unit: 'pza', location: 'Pasillo 2, estante A', quantity: 3, unitCost: 1350 },
];
const prisma = new PrismaClient();
const cookies = { value: '' };

function readPasswords() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8');
  const result = spawnSync('bash', ['-c', `
    for cuenta in administrador taller almacen chofer; do
      IFS= read -rsp "Contraseña de $cuenta: " clave || exit 1
      printf '\n' >&2
      printf '%s\n' "$clave"
    done
  `], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' });
  if (result.status !== 0) throw new Error('No se completó la captura de contraseñas.');
  return result.stdout;
}

async function main() {
  const [adminPassword, ...passwords] = readPasswords().split('\n');
  if (!adminPassword || profiles.some((_, i) => {
    const password = passwords[i] ?? '';
    return password.length < 16 || password.length > 128 || !password.trim();
  })) throw new Error('Usa de 16 a 128 caracteres para cada cuenta de prueba.');

  const origin = new URL(process.env.FRONTEND_ORIGINS?.split(',')[0] || process.env.RENDER_EXTERNAL_URL).origin;
  const base = `http://127.0.0.1:${process.env.PORT ?? 3000}`;

  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(cookies.value ? { Cookie: cookies.value } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const data = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}. ${data?.message ?? ''}`);
    return { response, data };
  }

  const { response, data } = await request('/api/auth/login', {
    username: 'administrador', password: adminPassword,
  });
  cookies.value = response.headers.get('set-cookie').split(';', 1)[0];

  try {
    if (data.user.role !== 'ADMIN') throw new Error('El usuario administrador requiere el rol ADMIN.');
    for (const profile of profiles) {
      const existing = await prisma.user.findUnique({
        where: { username: profile.username },
        select: { name: true, role: true, isActive: true },
      });
      if (existing && (existing.name !== profile.name || existing.role !== profile.role || !existing.isActive))
        throw new Error(`El usuario ${profile.username} ya existe con otros datos. Su cuenta se conservó.`);
    }

    let state = (await request('/api/operations')).data;
    async function submit(command) {
      state = (await request('/api/operations/commands', {
        commandId: randomUUID(), revision: state.revision, command,
      })).data;
    }
    for (const input of vehicles) {
      const existing = state.catalogs.vehicles.find((vehicle) => vehicle.fleetNumber === input.fleetNumber);
      if (existing) {
        if (existing.vin !== input.vin || existing.type !== input.type)
          throw new Error(`La unidad ${input.fleetNumber} ya existe con otros datos.`);
        continue;
      }
      await submit({ type: 'vehicle.save', clientId: randomUUID(), input });
    }
    for (const { quantity, unitCost, ...input } of products) {
      const existing = state.catalogs.products.find((product) => product.sku === input.sku);
      if (existing) {
        if (existing.name !== input.name || existing.unit !== input.unit)
          throw new Error(`El artículo ${input.sku} ya existe con otros datos.`);
        continue;
      }
      await submit({
        type: 'product.save',
        clientId: randomUUID(),
        input: { ...input, description: "Artículo ficticio para capacitación" },
        initial: { quantity, unitCost, occurredOn: dateToday(), supplier: 'Proveedor ficticio', receiptReference: 'CAPACITACIÓN' },
      });
    }

    const results = [];
    for (const [index, profile] of profiles.entries()) {
      const existing = await prisma.user.findUnique({ where: { username: profile.username }, select: { id: true } });
      if (existing) {
        results.push(`${profile.username} (existente, conserva su contraseña)`);
        continue;
      }
      await prisma.user.create({ data: { ...profile, passwordHash: await hashPassword(passwords[index]) } });
      results.push(`${profile.username} (creado)`);
    }
    await prisma.user.update({ where: { id: data.user.id, role: 'ADMIN' }, data: { name: 'Administración' } });
    console.log(`Carga ficticia lista: ${vehicles.map((v) => v.fleetNumber).join(', ')}; ${products.length} artículos; Administración y ${results.join(', ')}.`);
  } finally {
    await request('/api/auth/logout', {});
  }
}

main().catch((error) => {
  console.error(`Carga incompleta: ${error.message}`);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
