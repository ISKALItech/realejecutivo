// Ejecutar desde el servicio de pruebas para usar su base privada y su API.
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { hashPassword } = require('../dist/auth/password');
const { availableStock, dateToday } = require('@real-ejecutivo/domain');

const prisma = new PrismaClient();
const marker = randomBytes(4).toString('hex');
const origin = new URL(process.env.FRONTEND_ORIGINS?.split(',')[0] || process.env.RENDER_EXTERNAL_URL).origin;
const base = `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const testAccounts = [];
const cookies = new Map();
let step = 'conexión';

async function call(path, role, body, expected = 200) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(cookies.has(role) ? { Cookie: cookies.get(role) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (response.status !== expected)
    throw new Error(`${path}: HTTP ${response.status}. ${data.message ?? ''}`);
  return { response, data };
}

async function run() {
  await call('/health');
  step = 'inicio de sesión de los cuatro perfiles';
  for (const role of ['ADMIN', 'LEAD_MECHANIC', 'WAREHOUSE_CLERK', 'DRIVER']) {
    const username = `piloto.${role.toLowerCase()}.${marker}`;
    const password = randomBytes(24).toString('hex');
    const { id } = await prisma.user.create({
      data: { username, name: `Prueba ${role} ${marker}`, role, passwordHash: await hashPassword(password) },
      select: { id: true },
    });
    testAccounts.push(id);
    const { response, data } = await call('/api/auth/login', role, { username, password });
    assert.equal(data.user.role, role);
    cookies.set(role, response.headers.get('set-cookie').split(';', 1)[0]);
  }

  const view = async (role) => (await call('/api/operations', role)).data;
  const command = async (role, input, expected = 201) => {
    const { revision } = await view(role);
    return (await call('/api/operations/commands', role, {
      commandId: randomUUID(), revision, command: input,
    }, expected)).data;
  };
  const sprinter = randomUUID();
  step = 'alta de autobús y Sprinter';
  for (const [type, fleetNumber, clientId] of [
    ['bus', `PILOTO-BUS-${marker}`, randomUUID()],
    ['truck', `PILOTO-SPR-${marker}`, sprinter],
  ]) {
    await command('ADMIN', {
      type: 'vehicle.save', clientId,
      input: { type, fleetNumber, brand: 'Ficticia', model: 'Piloto', plate: '', vin: `TEST${clientId.replaceAll('-', '').slice(0, 13).toUpperCase()}`, year: 2025, odometer: 1000, note: 'Unidad ficticia de validación' },
    });
  }

  step = 'inventario, permisos y conteo';
  const productId = randomUUID();
  const today = dateToday();
  const product = {
    type: 'product.save', clientId: productId,
    input: { sku: `PILOTO-${marker}`, name: 'Filtro ficticio de validación', description: '', unit: 'pza', location: 'Estante de prueba' },
    initial: { quantity: 10, unitCost: 100, occurredOn: today, supplier: '', receiptReference: '' },
  };
  await command('DRIVER', product, 403);
  await command('WAREHOUSE_CLERK', product);
  await command('WAREHOUSE_CLERK', { type: 'stock.count', id: productId, input: { expected: 10, counted: 8, reason: 'Conteo ficticio del piloto' } });

  step = 'solicitud de chofer y orden de taller';
  const requestId = randomUUID();
  const orderId = randomUUID();
  const employeeId = randomUUID();
  await command('DRIVER', { type: 'request.create', clientId: requestId, input: { busId: sprinter, title: 'Reporte ficticio', description: 'Revisar filtro en la Sprinter de prueba.', odometer: '1000' } });
  await command('LEAD_MECHANIC', { type: 'workshop.save', change: { entity: 'employee', value: { id: employeeId, name: `Mecánico piloto ${marker}`, position: 'Mecánico', phone: '', active: true } } });
  await command('LEAD_MECHANIC', {
    type: 'order.create', clientId: orderId,
    form: {
      busId: sprinter, sourceRequestId: requestId, assignee: { kind: 'employee', id: employeeId, name: 'Mecánico piloto' },
      priority: 'Normal', reason: 'Prueba de flujo', scheduledDate: today, odometer: '1000',
      services: [{ id: 'cambio-filtro', catalogId: 'free:pilot-filter', maintenanceType: 'corrective', freeText: true, name: 'Cambio de filtro', category: 'Correctivo', hours: 1, assignee: '', instructions: 'Cambiar filtro y comprobar funcionamiento.', materials: [{ id: 'filtro', productId, quantity: 2 }] }],
    },
  });
  await command('LEAD_MECHANIC', { type: 'order.change', id: orderId, action: 'start', notes: '' });

  step = 'entrega, devolución y cierre';
  for (const returned of [0, 1])
    await command('WAREHOUSE_CLERK', { type: 'materials.confirm', id: orderId, totals: [{ productId, delivered: 2, returned }], notes: 'Movimiento ficticio' });
  await command('LEAD_MECHANIC', {
    type: 'order.finish', id: orderId,
    input: { date: today, odometer: 1000, performedServiceIds: ['cambio-filtro'], unperformedReasons: {}, supplyVarianceReason: 'Se usó un filtro y se devolvió el otro.', notes: 'Trabajo ficticio completado.', authorizeCirculation: true },
  });

  step = 'validación de la orden y persistencia';
  const snapshot = await view('ADMIN');
  const order = snapshot.workbench.orders.find((item) => item.id === orderId);
  assert.equal(order?.status, 'Finalizada');
  assert.equal(snapshot.workbench.circulationDecisions.find((item) => item.busId === sprinter)?.status, 'authorized');
  assert.equal(availableStock(snapshot.catalogs.products.find((item) => item.id === productId), snapshot.workbench.orders), 7);
  return order.number;
}

let orderNumber;
run()
  .then((number) => { orderNumber = number; })
  .catch((error) => {
    console.error(`Prueba incompleta en ${step}: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      if (testAccounts.length) {
        await prisma.$transaction([
          prisma.user.updateMany({ where: { id: { in: testAccounts } }, data: { isActive: false } }),
          prisma.authSession.deleteMany({ where: { userId: { in: testAccounts } } }),
        ]);
      }
      if (orderNumber) console.log(`Piloto verificado: orden ${orderNumber} finalizada, Sprinter autorizada, saldo 7 piezas. Cuentas temporales desactivadas. Lote ${marker}.`);
      else console.log(`Identificador del lote ficticio: ${marker}.`);
    } catch {
      console.error('No se pudo desactivar alguna cuenta temporal.');
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  });
