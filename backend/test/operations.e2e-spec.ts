import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  defaultCatalogs,
  dateToday,
  emptyForm,
  availableStock,
  externalTotal,
  type Command,
  type OperationsState,
  type OrderForm,
} from '@real-ejecutivo/domain';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';
import { hashPassword } from '../src/auth/password';

type Snapshot = OperationsState & { revision: number; draft: OrderForm | null };
const databaseTests =
  process.env.RUN_DATABASE_TESTS === '1' ? describe : describe.skip;
databaseTests('Operación completa con PostgreSQL aislado', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let revision = 0;
  const origin = 'http://127.0.0.1:5173';
  const cookies: Record<string, string> = {};
  const fixtureCredential = randomUUID();
  const actorIds: Record<string, string> = {};
  const vehicleId = randomUUID(),
    sprinterId = randomUUID(),
    productId = randomUUID(),
    requestId = randomUUID(),
    orderId = randomUUID(),
    tripId = randomUUID();
  const form: OrderForm = {
    ...emptyForm(),
    busId: vehicleId,
    sourceRequestId: requestId,
    odometer: '1000',
    assignee: {
      kind: 'employee',
      id: 'workshop-mechanic',
      name: 'Mecánico del taller',
    },
    services: [
      {
        id: 'service-1',
        catalogId: 'oil-change',
        name: 'CAF',
        category: 'Motor',
        hours: 2,
        assignee: '',
        instructions: '',
        materials: [
          { id: 'material-1', productId, quantity: 5, unitCost: 9999 },
        ],
      },
    ],
  };

  beforeAll(async () => {
    if (
      !/\/real_ejecutivo_test_[a-f0-9]+(?:\?|$)/.test(
        process.env.DATABASE_URL ?? '',
      )
    )
      throw new Error(
        'Estas pruebas requieren la BD temporal creada por npm run test:database. No se usará la base operativa.',
      );
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    for (const [key, role] of [
      ['admin', 'ADMIN'],
      ['mechanic', 'LEAD_MECHANIC'],
      ['warehouse', 'WAREHOUSE_CLERK'],
      ['driver', 'DRIVER'],
      ['other', 'DRIVER'],
      ['technician', 'TECHNICIAN'],
    ] as const) {
      const username = `ops-${key}`;
      const user = await prisma.user.create({
        data: {
          username,
          name: `Prueba ${key}`,
          role,
          passwordHash: await hashPassword(fixtureCredential),
        },
      });
      actorIds[key] = user.id;
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ username, password: fixtureCredential })
        .expect(200);
      cookies[key] = (
        login.headers['set-cookie'] as unknown as string[]
      )[0].split(';')[0];
    }
  }, 30000);
  afterAll(async () => {
    await app?.close();
  });
  const api = () => request(app.getHttpServer());
  async function latest(user = 'admin') {
    const response = await api()
      .get('/api/operations')
      .set('Cookie', cookies[user])
      .expect(200);
    const state = response.body as Snapshot;
    revision = state.revision;
    return state;
  }
  async function command(user: string, value: Command, status = 201) {
    const envelope = { revision, commandId: randomUUID(), command: value };
    const response = await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies[user])
      .set('Origin', origin)
      .send(envelope)
      .expect(status);
    if (status === 201) revision = (response.body as Snapshot).revision;
    return { envelope, state: response.body as Snapshot };
  }

  it('exige sesión, origen, esquema estricto y permisos reales', async () => {
    await api().get('/api/operations').expect(401);
    await latest();
    const c: Command = { type: 'draft.save', form: emptyForm() };
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.admin)
      .send({ commandId: randomUUID(), revision, command: c })
      .expect(403);
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.admin)
      .set('Origin', origin)
      .send({
        commandId: randomUUID(),
        revision,
        command: { ...c, actorId: 'forged' },
      })
      .expect(400);
    await command('driver', c, 403);
    await command(
      'warehouse',
      {
        type: 'vehicle.save',
        input: {
          fleetNumber: 'V',
          type: 'bus',
          brand: '',
          model: '',
          plate: '',
          vin: '',
          year: null,
          odometer: 0,
          note: '',
        },
        clientId: randomUUID(),
      },
      403,
    );
  });

  it('importa solo con confirmación de admin y conserva IDs sin atribuir actores demo', async () => {
    const catalogs = defaultCatalogs();
    catalogs.vehicles.push({
      ...catalogs.vehicles[0],
      id: sprinterId,
      fleetNumber: 'SPR-EXISTENTE',
      type: 'truck',
      plate: '',
      vin: '',
      odometer: 1000,
    });
    const legacy = {
      catalogs,
      workbench: {
        fleet: {
          reviewJobs: [],
          resolutions: [],
          cafCorrections: [],
          damages: [
            {
              id: 'sprinter-old-damage',
              busId: sprinterId,
              kind: 'Golpe',
              area: 'Puerta Sprinter',
              description: 'Historial anterior conservado',
              date: '2026-01-01',
              recordedAt: '2026-01-02T00:00:00Z',
              actorId: 'historic',
              actorName: 'Histórico',
            },
          ],
        },
        orders: [],
        requests: [
          {
            id: 'legacy-request',
            number: 'SOL-OLD',
            busId: catalogs.vehicles[0].id,
            title: 'Histórico',
            description: 'Origen no verificado',
            odometer: '',
            driverId: 'driver-demo',
            driverName: 'Demo',
            createdAt: new Date().toISOString(),
            status: 'pending',
          },
        ],
      },
      trips: [],
    };
    const body = {
      ...legacy,
      confirmed: true,
      commandId: randomUUID(),
      revision,
    };
    await api()
      .post('/api/operations/import')
      .set('Cookie', cookies.driver)
      .set('Origin', origin)
      .send(body)
      .expect(403);
    await api()
      .post('/api/operations/import')
      .set('Cookie', cookies.admin)
      .set('Origin', origin)
      .send({ ...body, confirmed: false })
      .expect(400);
    await api()
      .post('/api/operations/import')
      .set('Cookie', cookies.admin)
      .set('Origin', origin)
      .send(body)
      .expect(201);
    const state = await latest();
    expect(state.workbench.requests[0].driverId).toBe('driver-demo');
    expect(state.catalogs.vehicles[0].id).toBe(catalogs.vehicles[0].id);
    expect((await latest('driver')).workbench.requests).toHaveLength(0);
    await api()
      .post('/api/operations/import')
      .set('Cookie', cookies.admin)
      .set('Origin', origin)
      .send({ ...body, revision })
      .expect(409);
  });

  it('persiste catálogos, costos históricos y borradores privados; bloquea ediciones ajenas', async () => {
    await command('admin', {
      type: 'vehicle.save',
      clientId: vehicleId,
      input: {
        fleetNumber: 'OPS-BUS',
        type: 'bus',
        brand: 'Prueba',
        model: 'Modelo',
        plate: '',
        vin: '1HGCM82633A004352',
        year: 2025,
        odometer: 1000,
        note: '',
      },
    });
    await command('warehouse', {
      type: 'product.save',
      clientId: productId,
      input: { sku: 'OPS-OIL', name: 'Aceite API', description: '', unit: 'L' },
      initial: {
        quantity: 10,
        unitCost: 100,
        occurredOn: dateToday(),
        supplier: '',
        receiptReference: '',
      },
    });
    await command('mechanic', {
      type: 'service.save',
      id: 'oil-change',
      clientId: 'oil-change',
      input: {
        name: 'CAF',
        category: 'Motor',
        description: '',
        hours: 2,
        compatibleVehicleIds: [vehicleId],
        materials: [{ productId, quantity: 5 }],
      },
    });
    const state = await latest();
    expect(
      state.catalogs.products.find((p) => p.id === productId)?.entries[0],
    ).toMatchObject({ quantity: 10, unitCost: 100 });
    await command(
      'mechanic',
      {
        type: 'vehicle.save',
        id: vehicleId,
        clientId: vehicleId,
        input: {
          fleetNumber: 'OPS-BUS',
          type: 'bus',
          brand: 'Prueba',
          model: 'Modelo',
          plate: '',
          vin: '',
          year: 2025,
          odometer: 1000,
          note: '',
        },
      },
      403,
    );
    await command('mechanic', { type: 'draft.save', form });
    expect((await latest('mechanic')).draft?.busId).toBe(vehicleId);
    expect((await latest('admin')).draft).toBeNull();
  });

  it('comparte solicitudes entre dispositivos sin filtrar datos ajenos al chofer', async () => {
    await command('mechanic', {
      type: 'workshop.save',
      change: {
        entity: 'employee',
        value: {
          id: 'workshop-mechanic',
          name: 'Mecánico del taller',
          position: 'Mecánico',
          phone: '',
          active: true,
        },
      },
    });
    await command('driver', {
      type: 'request.create',
      clientId: requestId,
      input: {
        busId: vehicleId,
        title: 'Revisión',
        description: 'Solicito revisión',
        odometer: '1000',
      },
    });
    const state = await latest('mechanic');
    expect(
      state.workbench.requests.find((r) => r.id === requestId)?.driverId,
    ).toBe(actorIds.driver);
    const other = await latest('other');
    expect(other.workbench.requests).toHaveLength(0);
    expect(other.catalogs.products).toHaveLength(0);
    expect(other.workbench.orders).toHaveLength(0);
    await command('mechanic', {
      type: 'order.create',
      clientId: orderId,
      form,
    });
    const order = (await latest()).workbench.orders.find(
      (o) => o.id === orderId,
    )!;
    expect(order.createdBy?.id).toBe(actorIds.mechanic);
    expect(order.form.services[0].materials[0].unitCost).toBe(100);
    expect(
      (await latest('driver')).workbench.requests.find(
        (r) => r.id === requestId,
      ),
    ).toMatchObject({ status: 'converted', orderId });
    await command(
      'mechanic',
      { type: 'request.reject', id: requestId, reason: 'Intento duplicado' },
      400,
    );
  });

  it('no finaliza sin entrega; registra materiales una sola vez e inicia nuevo CAF', async () => {
    await command('mechanic', {
      type: 'order.change',
      id: orderId,
      action: 'start',
      notes: '',
    });
    const finish: Command = {
      type: 'order.finish',
      id: orderId,
      input: {
        date: dateToday(),
        odometer: 1100,
        performedServiceIds: ['service-1'],
        unperformedReasons: {},
        notes: 'Trabajo completo',
      },
    };
    await command('mechanic', finish, 400);
    const saved = await command('warehouse', {
      type: 'materials.confirm',
      id: orderId,
      totals: [{ productId, delivered: 5, returned: 0 }],
      notes: 'Entregado',
    });
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.warehouse)
      .set('Origin', origin)
      .send(saved.envelope)
      .expect(201);
    const state = await latest();
    const order = state.workbench.orders.find((o) => o.id === orderId)!;
    expect(order.materialConfirmations).toHaveLength(1);
    expect(
      availableStock(
        state.catalogs.products.find((p) => p.id === productId)!,
        state.workbench.orders,
      ),
    ).toBe(5);
    await command('mechanic', finish);
    await command(
      'mechanic',
      {
        type: 'caf.correct',
        vehicleId,
        input: {
          date: dateToday(),
          odometer: 1090,
          reason: 'Corrección extraordinaria',
          confirmed: true,
        },
      },
      403,
    );
    await command('admin', {
      type: 'caf.correct',
      vehicleId,
      input: {
        date: dateToday(),
        odometer: 1090,
        reason: 'Corrección extraordinaria',
        confirmed: true,
      },
    });
    expect((await latest()).workbench.fleet?.cafCorrections[0]).toMatchObject({
      before: { odometer: 1100 },
      after: { odometer: 1090 },
      actorId: actorIds.admin,
    });
  });

  it('valida revisiones, daños y reparaciones en el servidor', async () => {
    await command('admin', {
      type: 'review.save',
      id: 'general',
      clientId: 'general',
      input: {
        name: 'General',
        description: '',
        frequency: 'days',
        intervalDays: 30,
        aspects: [{ id: 'a1', text: 'Frenos' }],
      },
    });
    await command('mechanic', {
      type: 'review.record',
      vehicleId,
      templateId: 'general',
      input: { date: dateToday(), answers: { a1: 'good' }, notes: '' },
    });
    await command('mechanic', {
      type: 'damage.add',
      vehicleId,
      input: {
        kind: 'Golpe',
        area: 'Puerta',
        description: 'Golpe de prueba',
        date: dateToday(),
      },
    });
    const state = await latest();
    const damage = state.workbench.fleet!.damages[0];
    await command('mechanic', {
      type: 'incident.resolve',
      vehicleId,
      sourceId: `damage:${damage.id}`,
      notes: 'Reparado',
      orderId: '',
    });
    expect((await latest()).workbench.fleet?.resolutions).toHaveLength(1);
  });

  it('valida pre/post y cierre único, conservando la versión de plantilla', async () => {
    await command('admin', {
      type: 'review.save',
      id: 'trip',
      clientId: 'trip',
      input: {
        name: 'Viaje',
        description: '',
        frequency: 'trip',
        intervalDays: null,
        aspects: [{ id: 't1', text: 'Salida de emergencia' }],
      },
    });
    await command('driver', {
      type: 'trip.start',
      clientId: tripId,
      input: {
        busId: vehicleId,
        departureDate: dateToday(),
        returnDate: dateToday(),
      },
    });
    await command(
      'driver',
      {
        type: 'trip.submit',
        id: tripId,
        stage: 'post',
        answers: { t1: 'good' },
        notes: '',
        templateId: 'trip',
      },
      400,
    );
    await command(
      'other',
      {
        type: 'trip.submit',
        id: tripId,
        stage: 'pre',
        answers: { t1: 'good' },
        notes: '',
        templateId: 'trip',
      },
      400,
    );
    await command('driver', {
      type: 'trip.submit',
      id: tripId,
      stage: 'pre',
      answers: { t1: 'good' },
      notes: '',
      templateId: 'trip',
    });
    await command(
      'mechanic',
      { type: 'trip.close', id: tripId, notes: '' },
      400,
    );
    await command('driver', {
      type: 'trip.submit',
      id: tripId,
      stage: 'post',
      answers: { t1: 'fault' },
      notes: 'Falla observada',
      templateId: 'trip',
    });
    await command('mechanic', {
      type: 'trip.close',
      id: tripId,
      notes: 'Revisado',
    });
    await command(
      'mechanic',
      { type: 'trip.close', id: tripId, notes: 'Segundo cierre' },
      400,
    );
    expect((await latest('driver')).trips[0]).toMatchObject({
      id: tripId,
      closingNotes: 'Revisado',
      closedBy: { id: actorIds.mechanic },
      template: { version: 2 },
    });
  });

  it('registra externos con costos propios, recarga sin tocar stock y rechaza roles/campos ajenos', async () => {
    const before = await latest();
    const value: Command = {
      type: 'external.record',
      vehicleId,
      input: {
        kind: 'roadside',
        date: dateToday(),
        description: 'Reparación externa',
        provider: 'Empresa de carretera',
        materialsCost: 123.45,
        laborCost: 0,
        notes: 'Sin inventario',
      },
    };
    for (const role of ['driver', 'warehouse', 'technician'])
      await command(role, value, 403);
    await command('mechanic', { ...value, vehicleId: randomUUID() }, 400);
    await command(
      'admin',
      { ...value, input: { ...value.input, materialsCost: -1 } },
      400,
    );
    await command(
      'admin',
      { ...value, input: { ...value.input, laborCost: 0.001 } },
      400,
    );
    await command(
      'admin',
      { ...value, input: { ...value.input, date: '2026-02-30' } },
      400,
    );
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.admin)
      .set('Origin', origin)
      .send({
        revision,
        commandId: randomUUID(),
        command: {
          ...value,
          input: { ...value.input, total: 1, actorId: 'forged' },
        },
      })
      .expect(400);
    const saved = await command('mechanic', value);
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.mechanic)
      .set('Origin', origin)
      .send(saved.envelope)
      .expect(201);
    const after = await latest();
    expect(after.workbench.externalServices).toHaveLength(1);
    expect(after.workbench.externalServices![0]).toMatchObject({
      busId: vehicleId,
      actorId: actorIds.mechanic,
      actorName: 'Prueba mechanic',
      date: dateToday(),
    });
    expect(externalTotal(after.workbench.externalServices![0])).toBe(123.45);
    expect(after.catalogs).toEqual(before.catalogs);
    expect(after.workbench.orders).toEqual(before.workbench.orders);
    expect(after.workbench.fleet).toEqual(before.workbench.fleet);
    expect(after.workbench.circulationDecisions).toEqual(
      before.workbench.circulationDecisions,
    );
    expect(
      (await latest('warehouse')).workbench.externalServices,
    ).toBeUndefined();
    expect((await latest('driver')).workbench.externalServices).toBeUndefined();
  });

  it('conserva decisiones explícitas y su historial sin autorización implícita inicial', async () => {
    const before = await latest();
    expect(before.workbench.circulationDecisions?.[0].status).toBe(
      'unauthorized',
    );
    for (const role of ['driver', 'warehouse', 'technician'])
      await command(
        role,
        { type: 'circulation.decide', vehicleId, status: 'authorized' },
        403,
      );
    await command('admin', {
      type: 'circulation.decide',
      vehicleId,
      status: 'authorized',
    });
    await command('mechanic', {
      type: 'circulation.decide',
      vehicleId,
      status: 'unauthorized',
    });
    const state = await latest();
    expect(
      state.workbench.circulationDecisions?.slice(0, 2).map((d) => d.status),
    ).toEqual(['unauthorized', 'authorized']);
    expect(
      state.workbench.circulationDecisions?.slice(0, 2).map((d) => d.actorId),
    ).toEqual([actorIds.mechanic, actorIds.admin]);
    expect(
      state.workbench.circulationDecisions?.every(
        (d) => d.busId === vehicleId && !Number.isNaN(Date.parse(d.recordedAt)),
      ),
    ).toBe(true);
    expect(
      (await latest('driver')).workbench.circulationDecisions,
    ).toBeUndefined();
    expect(
      (await latest('warehouse')).workbench.circulationDecisions,
    ).toBeUndefined();
  });

  it('consulta incidencias mínimas solo de la unidad del caso propio, incluyendo resueltas sin autores/costos', async () => {
    await latest();
    const otherBus = (await latest()).catalogs.vehicles.find(
      (v) => v.type === 'bus' && v.id !== vehicleId,
    )!;
    await command('mechanic', {
      type: 'damage.add',
      vehicleId: otherBus.id,
      input: {
        kind: 'Golpe',
        area: 'OTRA-UNIDAD',
        description: 'No debe aparecer',
        date: dateToday(),
      },
    });
    const path = `/api/operations/trips/${tripId}/incidents`;
    await api().get(path).expect(401);
    for (const role of ['warehouse', 'technician'])
      await api().get(path).set('Cookie', cookies[role]).expect(403);
    await api().get(path).set('Cookie', cookies.other).expect(404);
    await api()
      .get('/api/operations/trips/missing/incidents')
      .set('Cookie', cookies.driver)
      .expect(404);
    for (const role of ['driver', 'admin', 'mechanic']) {
      const response = await api()
        .get(path)
        .set('Cookie', cookies[role])
        .expect(200);
      const incidents = (
        response.body as {
          incidents: { id: string; resolved: boolean; title: string }[];
        }
      ).incidents;
      expect(incidents.some((i) => i.resolved)).toBe(true);
      expect(incidents.some((i) => !i.resolved)).toBe(true);
      expect(incidents.some((i) => i.title.includes('OTRA-UNIDAD'))).toBe(
        false,
      );
      for (const item of incidents)
        expect(Object.keys(item).sort()).toEqual([
          'date',
          'description',
          'id',
          'origin',
          'resolved',
          'title',
        ]);
      expect(JSON.stringify(incidents)).not.toContain(actorIds.mechanic);
      expect(JSON.stringify(incidents)).not.toContain('Prueba mechanic');
    }
  });

  it('rechaza cierre inferior a apertura, admite captura histórica sin usar máximo posterior y conserva circulación', async () => {
    const state = await latest();
    const id = randomUUID();
    await command('mechanic', {
      type: 'order.create',
      clientId: id,
      form: {
        ...form,
        sourceRequestId: undefined,
        services: form.services.map((s) => ({ ...s, materials: [] })),
      },
    });
    await command('mechanic', {
      type: 'order.change',
      id,
      action: 'start',
      notes: '',
    });
    const finish: Command = {
      type: 'order.finish',
      id,
      input: {
        date: '2026-01-01',
        odometer: 1,
        performedServiceIds: ['service-1'],
        unperformedReasons: {},
        notes: '',
      },
    };
    const failed = await command('mechanic', finish, 400);
    expect((failed.state as unknown as { message: string }).message).toContain(
      'apertura',
    );
    await command('mechanic', {
      ...finish,
      input: { ...finish.input, odometer: 1000 },
    });
    const after = await latest();
    expect(
      after.workbench.orders.find((o) => o.id === id)?.completion?.odometer,
    ).toBe(1000);
    expect(after.workbench.circulationDecisions?.[0]).toMatchObject({
      orderId: id,
      status: 'unauthorized',
    });
    expect(after.workbench.circulationDecisions?.slice(1)).toEqual(
      state.workbench.circulationDecisions,
    );
    expect(after.workbench.externalServices).toEqual(
      state.workbench.externalServices,
    );
  });

  it('una Sprinter heredada conserva identidad/historial y completa solicitud, orden, revisión, externo y circulación', async () => {
    const before = await latest();
    const existing = before.catalogs.vehicles.find((v) => v.id === sprinterId)!;
    expect(existing.type).toBe('truck');
    expect(
      (await latest('driver')).catalogs.vehicles.find(
        (v) => v.id === sprinterId,
      ),
    ).toEqual(existing);
    const id = randomUUID(),
      request = randomUUID(),
      service = randomUUID();
    await command('driver', {
      type: 'request.create',
      clientId: request,
      input: {
        busId: sprinterId,
        title: 'Servicio Sprinter',
        description: 'Mantenimiento de pasajeros',
        odometer: '1000',
      },
    });
    await command('mechanic', {
      type: 'service.save',
      clientId: service,
      input: {
        name: 'Servicio Sprinter',
        category: 'Eléctrico',
        hours: 1,
        description: 'Revisar',
        compatibleVehicleIds: [sprinterId],
        materials: [{ productId, quantity: 1 }],
      },
    });
    await command('mechanic', {
      type: 'order.create',
      clientId: id,
      form: {
        ...form,
        busId: sprinterId,
        sourceRequestId: request,
        services: [
          {
            ...form.services[0],
            catalogId: service,
            name: 'Servicio Sprinter',
            materials: [{ id: 'spr-m', productId, quantity: 1 }],
          },
        ],
      },
    });
    await command('mechanic', {
      type: 'order.change',
      id,
      action: 'start',
      notes: '',
    });
    const finish: Command = {
      type: 'order.finish',
      id,
      input: {
        date: dateToday(),
        odometer: 1100,
        performedServiceIds: ['service-1'],
        unperformedReasons: {},
        notes: 'Sprinter terminada',
      },
    };
    await command('mechanic', finish, 400);
    await command('warehouse', {
      type: 'materials.confirm',
      id,
      totals: [{ productId, delivered: 1, returned: 0 }],
      notes: '',
    });
    await command('mechanic', finish);
    await command('mechanic', {
      type: 'review.record',
      vehicleId: sprinterId,
      templateId: 'general',
      input: {
        date: dateToday(),
        answers: { a1: 'good' },
        notes: 'General Sprinter',
      },
    });
    const stockBefore = await latest();
    for (const role of ['driver', 'warehouse', 'technician']) {
      await command(
        role,
        {
          type: 'external.record',
          vehicleId: sprinterId,
          input: {
            kind: 'roadside',
            date: dateToday(),
            description: 'Sprinter carretera',
            provider: 'Prestador',
            materialsCost: 5,
            laborCost: 10,
            notes: '',
          },
        },
        403,
      );
      await command(
        role,
        {
          type: 'circulation.decide',
          vehicleId: sprinterId,
          status: 'authorized',
        },
        403,
      );
    }
    await command('mechanic', {
      type: 'external.record',
      vehicleId: sprinterId,
      input: {
        kind: 'roadside',
        date: dateToday(),
        description: 'Sprinter carretera',
        provider: 'Prestador',
        materialsCost: 5,
        laborCost: 10,
        notes: '',
      },
    });
    await command('admin', {
      type: 'circulation.decide',
      vehicleId: sprinterId,
      status: 'authorized',
    });
    await command('mechanic', {
      type: 'circulation.decide',
      vehicleId: sprinterId,
      status: 'unauthorized',
    });
    const after = await latest();
    expect(after.catalogs).toEqual(stockBefore.catalogs);
    expect(after.workbench.orders).toEqual(stockBefore.workbench.orders);
    expect(after.catalogs.vehicles.find((v) => v.id === sprinterId)).toEqual(
      existing,
    );
    expect(
      after.workbench.fleet?.damages.find(
        (d) => d.id === 'sprinter-old-damage',
      ),
    ).toEqual(
      before.workbench.fleet?.damages.find(
        (d) => d.id === 'sprinter-old-damage',
      ),
    );
    expect(
      after.workbench.externalServices?.find((r) => r.busId === sprinterId)
        ?.description,
    ).toBe('Sprinter carretera');
    expect(
      after.workbench.circulationDecisions
        ?.filter((r) => r.busId === sprinterId)
        .slice(0, 2)
        .map((r) => r.status),
    ).toEqual(['unauthorized', 'authorized']);
  });

  it('registra proveedor, piezas por pedido, recuperación de devolución y cierre explícito con persistencia', async () => {
    await latest();
    const supplier = randomUUID(),
      materials = randomUUID(),
      part = randomUUID(),
      id = randomUUID();
    for (const [pid, kind] of [
      [supplier, 'service'],
      [materials, 'materials'],
    ] as const)
      await command('mechanic', {
        type: 'workshop.save',
        change: {
          entity: 'supplier',
          value: {
            id: pid,
            name: `Proveedor ${kind}`,
            kind,
            service: kind === 'service' ? 'Puertas' : '',
            location: '',
            phone: '123456',
            officePhone: '',
            email: '',
            notes: '',
            active: true,
          },
        },
      });
    const partChange: Command = {
      type: 'workshop.save',
      change: {
        entity: 'part',
        value: {
          id: part,
          identifier: 'PUERTA-PEDIDO',
          name: 'Pieza fuera de almacén',
          supplierId: materials,
          cost: 100,
          notes: 'Por pedido',
          vehicleIds: [vehicleId, sprinterId],
          active: true,
        },
      },
    };
    await command('warehouse', partChange, 403);
    await command('driver', partChange, 403);
    await command('mechanic', partChange);
    await command('mechanic', {
      type: 'order.create',
      clientId: id,
      form: {
        ...form,
        sourceRequestId: undefined,
        assignee: { kind: 'supplier', id: supplier, name: 'No confiar' },
        estimatedCompletion: dateToday(),
        orderedParts: [
          {
            partId: part,
            identifier: '',
            name: '',
            supplier: '',
            quantity: 2,
            unitCost: 9999,
          },
        ],
        services: [
          {
            id: 'repair',
            catalogId: 'free:door',
            name: 'Ajuste de puerta',
            category: 'Correctivo',
            hours: 1,
            assignee: '',
            instructions: 'Ajustar',
            freeText: true,
            maintenanceType: 'corrective',
            materials: [{ id: 'stock', productId, quantity: 1 }],
          },
        ],
      },
    });
    expect((await latest()).workbench.circulationDecisions?.[0]).toMatchObject({
      status: 'unauthorized',
      orderId: id,
    });
    await command('mechanic', {
      type: 'order.change',
      id,
      action: 'start',
      notes: '',
    });
    await command('mechanic', {
      type: 'order.change',
      id,
      action: 'pause',
      notes: 'Esperar pieza',
    });
    await command('mechanic', {
      type: 'circulation.decide',
      vehicleId,
      status: 'authorized',
    });
    await command('mechanic', {
      type: 'order.change',
      id,
      action: 'resume',
      notes: 'Ya llegó',
    });
    expect((await latest()).workbench.circulationDecisions?.[0].status).toBe(
      'unauthorized',
    );
    await command(
      'warehouse',
      {
        type: 'parts.confirm',
        id,
        lines: [{ partId: part, received: 0, delivered: 1, returned: 0 }],
        notes: '',
      },
      400,
    );
    const received = await command('warehouse', {
      type: 'parts.confirm',
      id,
      lines: [{ partId: part, received: 1, delivered: 1, returned: 0 }],
      notes: 'Recepción por pedido',
    });
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.warehouse)
      .set('Origin', origin)
      .send(received.envelope)
      .expect(201);
    for (const returned of [0, 1, 0])
      await command('warehouse', {
        type: 'materials.confirm',
        id,
        totals: [{ productId, delivered: 1, returned }],
        notes: returned === 0 ? 'Se entrega / recupera' : 'Se devuelve',
      });
    const input = {
      kind: 'external' as const,
      date: dateToday(),
      description: 'Reparación por proveedor en taller',
      provider: 'Proveedor service',
      providerId: supplier,
      orderId: id,
      materialsCost: 0,
      laborCost: 450,
      notes: '',
    };
    await command('mechanic', { type: 'external.record', vehicleId, input });
    await command(
      'mechanic',
      { type: 'external.record', vehicleId, input },
      400,
    );
    const finishPartial: Command = {
      type: 'order.finish',
      id,
      input: {
        date: dateToday(),
        odometer: 1000,
        performedServiceIds: ['repair'],
        unperformedReasons: {},
        notes: 'Revisado',
        authorizeCirculation: true,
      },
    };
    await command('mechanic', finishPartial, 400);
    await command('mechanic', {
      ...finishPartial,
      input: { ...finishPartial.input, supplyVarianceReason: 'Solo se necesitó una pieza' },
    });
    const state = await latest();
    const order = state.workbench.orders.find((v) => v.id === id)!;
    expect(order.status).toBe('Finalizada');
    expect(order.completion?.supplyVarianceReason).toBe('Solo se necesitó una pieza');
    expect(order.form.assignee?.name).toBe('Proveedor service');
    expect(order.form.orderedParts?.[0].unitCost).toBe(100);
    expect(order.partConfirmations).toHaveLength(1);
    expect(order.materialConfirmations).toHaveLength(3);
    expect(order.materialConfirmations?.[2].lines[0].returned).toBe(-1);
    expect(
      state.workbench.externalServices?.filter((v) => v.orderId === id),
    ).toHaveLength(1);
    expect(state.workbench.circulationDecisions?.[0].status).toBe('authorized');
    const driverState = await latest('driver');
    expect(driverState.workbench.workshop?.suppliers).toEqual([]);
    expect(driverState.workbench.workshop?.parts).toEqual([]);
  });

  it('pre/post descuenta y recupera artículos auditados y crea solicitud vinculada una sola vez', async () => {
    await latest();
    const article = randomUUID(),
      id = randomUUID();
    await command('mechanic', {
      type: 'workshop.save',
      change: {
        entity: 'article',
        value: {
          id: article,
          busId: vehicleId,
          name: 'Herramienta de viaje',
          category: 'Herramienta',
          quantity: 2,
          active: true,
        },
        reason: 'Dotación inicial',
      },
    });
    await command('driver', {
      type: 'trip.start',
      clientId: id,
      input: {
        busId: vehicleId,
        departureDate: dateToday(),
        returnDate: dateToday(),
      },
    });
    const pre: Command = {
      type: 'trip.submit',
      id,
      stage: 'pre',
      templateId: 'trip',
      answers: { t1: 'fault' },
      notes: 'Falta herramienta y salida atascada',
      articleCounts: { [article]: 1 },
      faultActions: { t1: 'request' },
    };
    await command('driver', { ...pre, notes: '' }, 400);
    const sent = await command('driver', pre);
    await api()
      .post('/api/operations/commands')
      .set('Cookie', cookies.driver)
      .set('Origin', origin)
      .send(sent.envelope)
      .expect(201);
    await command('driver', {
      type: 'trip.submit',
      id,
      stage: 'post',
      answers: { t1: 'good' },
      notes: 'Herramienta recuperada',
      articleCounts: { [article]: 2 },
    });
    const state = await latest();
    expect(
      state.workbench.workshop?.articles.find((v) => v.id === article)
        ?.quantity,
    ).toBe(2);
    expect(
      state.workbench.workshop?.articleMovements.filter((v) => v.tripId === id),
    ).toHaveLength(2);
    expect(
      state.workbench.requests.filter(
        (v) => v.sourceIncidentId === `trip:${id}:pre:t1`,
      ),
    ).toHaveLength(1);
    expect(
      state.trips.find((v) => v.id === id)?.pre?.articles?.[0].quantity,
    ).toBe(1);
    await command('mechanic', { type: 'trip.close', id, notes: 'Revisado' });
  });

  it('Sprinter completa pre/post/cierre manteniendo un solo caso abierto por unidad y roles', async () => {
    await latest();
    const id = randomUUID();
    const start: Command = {
      type: 'trip.start',
      clientId: id,
      input: {
        busId: sprinterId,
        departureDate: dateToday(),
        returnDate: dateToday(),
      },
    };
    for (const role of ['warehouse', 'mechanic', 'technician'])
      await command(role, start, 403);
    await command('driver', start);
    await command('other', { ...start, clientId: randomUUID() }, 400);
    const path = `/api/operations/trips/${id}/incidents`;
    const incidents = await api()
      .get(path)
      .set('Cookie', cookies.driver)
      .expect(200);
    expect(JSON.stringify(incidents.body)).toContain(
      'Historial anterior conservado',
    );
    await api().get(path).set('Cookie', cookies.other).expect(404);
    await command(
      'driver',
      {
        type: 'trip.submit',
        id,
        stage: 'post',
        answers: { t1: 'good' },
        notes: '',
        templateId: 'trip',
      },
      400,
    );
    await command('driver', {
      type: 'trip.submit',
      id,
      stage: 'pre',
      answers: { t1: 'fault' },
      notes: 'Sprinter pre',
      templateId: 'trip',
    });
    await command('mechanic', { type: 'trip.close', id, notes: '' }, 400);
    await command(
      'other',
      {
        type: 'trip.submit',
        id,
        stage: 'post',
        answers: { t1: 'good' },
        notes: '',
      },
      400,
    );
    await command('driver', {
      type: 'trip.submit',
      id,
      stage: 'post',
      answers: { t1: 'good' },
      notes: 'Sprinter post',
    });
    await command('driver', { type: 'trip.close', id, notes: '' }, 403);
    await command('mechanic', { type: 'trip.close', id, notes: 'Revisada' });
    await command('mechanic', { type: 'trip.close', id, notes: '' }, 400);
    const after = await latest();
    expect(after.trips.find((t) => t.id === id)).toMatchObject({
      busId: sprinterId,
      fleetNumber: 'SPR-EXISTENTE',
      closingNotes: 'Revisada',
      pre: { notes: 'Sprinter pre' },
      post: { notes: 'Sprinter post' },
    });
    expect(
      after.workbench.circulationDecisions?.find((r) => r.busId === sprinterId)
        ?.status,
    ).toBe('unauthorized');
    await command('driver', { ...start, clientId: randomUUID() });
  });

  it('serializa capturas simultáneas sin perder entradas y conserva auditoría', async () => {
    await latest();
    const bodies = [1, 2].map((n) => ({
      commandId: randomUUID(),
      revision,
      command: {
        type: 'stock.add',
        id: productId,
        input: {
          quantity: n,
          unitCost: 100,
          occurredOn: dateToday(),
          supplier: '',
          receiptReference: '',
        },
      },
    }));
    const responses = await Promise.all(
      bodies.map((body) =>
        api()
          .post('/api/operations/commands')
          .set('Cookie', cookies.warehouse)
          .set('Origin', origin)
          .send(body),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(
      (await latest()).catalogs.products.find((p) => p.id === productId)
        ?.entries,
    ).toHaveLength(2);
    expect(await prisma.operationEvent.count()).toBe(revision);
    const row = await prisma.operationState.findUniqueOrThrow({
      where: { id: 1 },
    });
    expect(row.revision).toBe(revision);
  });
  it('cuadra un conteo físico y conserva el saldo después de una entrega y devolución', async () => {
    const id = randomUUID();
    const order = randomUUID();
    await command('warehouse', {
      type: 'product.save',
      clientId: id,
      input: { sku: 'CONTEO-01', name: 'Filtro de conteo', description: '', unit: 'pza', location: 'Estante B' },
      initial: { quantity: 10, unitCost: 50, occurredOn: dateToday(), supplier: '', receiptReference: '' },
    });
    const count: Command = { type: 'stock.count', id, input: { expected: 10, counted: 8, reason: 'Conteo de anaquel' } };
    await command('driver', count, 403);
    await command('warehouse', count);
    await command('warehouse', count, 400);
    await command('mechanic', {
      type: 'order.create',
      clientId: order,
      form: {
        ...form,
        sourceRequestId: undefined,
        services: form.services.map((service) => ({
          ...service, catalogId: 'free:count-test', name: 'Cambio de filtro', category: 'Correctivo', instructions: 'Reemplazar filtro',
          freeText: true, maintenanceType: 'corrective', materials: [{ id: 'count-material', productId: id, quantity: 2 }],
        })),
      },
    });
    for (const returned of [0, 1])
      await command('warehouse', {
        type: 'materials.confirm',
        id: order,
        totals: [{ productId: id, delivered: 2, returned }],
        notes: '',
      });
    const current = await latest();
    const product = current.catalogs.products.find((item) => item.id === id)!;
    expect(product.location).toBe('Estante B');
    expect(product.entries).toHaveLength(1);
    expect(product.counts).toEqual([expect.objectContaining({
      previous: 10, counted: 8, reason: 'Conteo de anaquel', actorId: actorIds.warehouse,
    })]);
    expect(availableStock(product, current.workbench.orders)).toBe(7);
  });

  it('conserva evidencia JPEG en PostgreSQL y solo roles autorizados aprueban el Post', async () => {
    await latest();
    const busId = randomUUID();
    const id = randomUUID();
    await command('admin', {
      type: 'vehicle.save', clientId: busId,
      input: {
        fleetNumber: 'DEMO-FOTOS-01', type: 'bus', brand: 'Prueba', model: 'Modelo',
        plate: '', vin: '1HGCM82633A004355', year: 2025, odometer: 1000, note: '',
      },
    });
    const { state } = await command('driver', {
      type: 'trip.start', clientId: id,
      input: { busId, departureDate: dateToday(), returnDate: dateToday(),
        detail: { destination: 'Ruta ficticia', folio: 'DEMO-001' } },
    });
    const required = ['re-physical-body', 're-physical-interior', 're-physical-wheels',
      're-mechanical-dashboard', 're-mechanical-lights', 're-mechanical-controls', 're-mechanical-leaks'];
    const additional = state.catalogs.reviews.find(review => review.id === 'trip')?.aspects.map(a => a.id) ?? [];
    const checks = Object.fromEntries([...required, ...additional].map(key => [key, 'good' as const]));
    await command('driver', {
      type: 'trip.submit', id, stage: 'pre', templateId: 'trip', notes: 'Golpe previo en costado',
      odometer: 1000, answers: { ...checks, 're-physical-body': 'fault' },
      faultActions: { 're-physical-body': 'damage' },
    });
    const approval: Command = { type: 'trip.close', id, notes: 'Foto y lista verificadas' };
    await command('mechanic', approval, 400);
    await command('driver', {
      type: 'trip.submit', id, stage: 'post', answers: checks, notes: '', odometer: 1685,
    });
    const sourceId = `trip:${id}:pre:re-physical-body`;
    // Foto JPEG sintética de 16x16, sin datos personales.
    const base64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDraKKK/KD7Q//Z';
    const upload = () => api().post('/api/operations/damage-photos').set('Origin', origin);
    await upload().set('Cookie', cookies.other).send({ tripId: id, sourceId, base64 }).expect(404);
    const photo = await upload().set('Cookie', cookies.driver)
      .send({ tripId: id, sourceId, base64 }).expect(201);
    const photoId = String(photo.body.id);
    const saved = await prisma.tripDamagePhoto.findUniqueOrThrow({ where: { id: photoId } });
    expect(saved).toMatchObject({ unitId: busId, tripId: id, sourceId, stage: 'Pre trip', driverId: actorIds.driver, uploadedById: actorIds.driver });
    expect(Buffer.from(saved.content).toString('base64')).toBe(base64);
    const gallery = await api().get('/api/operations/damage-photos').query({ tripId: id })
      .set('Cookie', cookies.driver).expect(200);
    expect(gallery.body.photos).toEqual([expect.objectContaining({ id: photoId, sourceId })]);
    expect(gallery.body.photos[0]).not.toHaveProperty('driverName');
    expect(gallery.body.photos[0]).not.toHaveProperty('content');
    const photoUrl = `/api/operations/damage-photos/${photoId}`;
    await api().get(photoUrl).query({ tripId: id }).expect(401);
    await api().get(photoUrl).query({ tripId: id }).set('Cookie', cookies.other).expect(404);
    await api().get(photoUrl).query({ unitId: vehicleId }).set('Cookie', cookies.admin).expect(404);
    const downloaded = await api().get(photoUrl).query({ tripId: id }).set('Cookie', cookies.driver)
      .expect('Content-Type', /image\/jpeg/).expect('Cache-Control', 'private, no-store').expect(200);
    expect(Buffer.from(downloaded.body as Buffer).toString('base64')).toBe(base64);
    const staffGallery = await api().get('/api/operations/damage-photos').query({ unitId: busId, driver: 'prueba driver' })
      .set('Cookie', cookies.admin).expect(200);
    expect(staffGallery.body.photos).toEqual([expect.objectContaining({ id: photoId, driverName: 'Prueba driver' })]);
    await command('driver', approval, 403);
    await command('mechanic', approval);
    const reloaded = await latest('driver');
    expect(reloaded.trips.find(t => t.id === id)).toMatchObject({
      closedBy: { id: actorIds.mechanic },
      closingNotes: 'Foto y lista verificadas',
      post: { odometer: 1685 },
    });
    await upload().set('Cookie', cookies.driver).send({ tripId: id, sourceId, base64 }).expect(403);
    await api().get(photoUrl).query({ tripId: id }).set('Cookie', cookies.driver).expect(200);
  });

  it('guarda y concilia combustible sin exponer importes ni duplicarlos en la liquidación', async () => {
    await latest();
    const busId = randomUUID(), id = randomUUID(), loadId = randomUUID();
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tijuana', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const day = ['year', 'month', 'day'].map(field => parts.find(p => p.type === field)!.value).join('-');
    await command('admin', { type: 'vehicle.save', clientId: busId, input: {
      type: 'truck', fleetNumber: 'DEMO-DIESEL', brand: 'Prueba', model: 'Modelo', year: 2024,
      plate: '', vin: '1HGCM82633A004356', note: '', odometer: 1000,
    } });
    const { state } = await command('driver', { type: 'trip.start', clientId: id,
      input: { busId, departureDate: day, returnDate: day, detail: { destination: 'Ruta de prueba', folio: 'DEMO-DIESEL' } },
    });
    const keys = ['re-physical-body', 're-physical-interior', 're-physical-wheels', 're-mechanical-dashboard',
      're-mechanical-lights', 're-mechanical-controls', 're-mechanical-leaks',
      ...(state.catalogs.reviews.find(r => r.id === 'trip')?.aspects.map(a => a.id) ?? [])];
    const answers = Object.fromEntries(keys.map(key => [key, 'good' as const]));
    const capture: Command = { type: 'trip.fuel.add', id, loadId, input: {
      fueledAt: now.toISOString(), fuelType: 'diesel', receipt: '', odometer: 1300,
      liters: 30, cents: 75000, station: 'Estación de prueba', payment: 'credit', fullTank: false,
    } };
    await command('driver', capture, 400);
    await command('driver', { type: 'trip.submit', id, stage: 'pre', templateId: 'trip', answers, odometer: 1000, notes: '' });
    await command('other', capture, 400);
    const reply = await command('driver', capture);
    const replay = await api().post('/api/operations/commands').set('Origin', origin).set('Cookie', cookies.driver).send(reply.envelope).expect(201);
    expect(replay.body.revision).toBe(revision);
    await command('driver', { ...capture, loadId: randomUUID() }, 400);
    const verify: Command = { type: 'trip.fuel.review', id, loadId, status: 'verified', note: '', receipt: 'PRUEBA-100' };
    await command('driver', verify, 403);
    await command('mechanic', verify, 403);
    await command('admin', verify);
    expect((await latest('mechanic')).trips.find(t => t.id === id)).not.toHaveProperty('fuelLoads');
    expect((await latest('other')).trips.find(t => t.id === id)).toBeUndefined();
    const post = { type: 'trip.submit', id, stage: 'post', answers, odometer: 1200, notes: '' } as const;
    await command('driver', post, 400);
    await command('driver', { ...post, odometer: 1600 });
    const settlement: Command = { type: 'trip.settle', id, input: {
      startKm: 1000, endKm: 1600, advanceCents: 0, tripValueCents: 1600000, operatorRateBps: 1600, expenses: [], fuel: [],
    } };
    await command('driver', settlement);
    await command('admin', { type: 'trip.fuel.review', id, loadId, status: 'void', note: 'No editar liquidación enviada' }, 400);
    const saved = (await latest()).trips.find(t => t.id === id);
    expect(saved?.fuelLoads).toEqual([expect.objectContaining({
      id: loadId, enteredBy: actorIds.driver, receipt: '',
      review: expect.objectContaining({ userId: actorIds.admin, receipt: 'PRUEBA-100', status: 'verified' }),
    })]);
    expect(saved?.settlement?.fuel).toEqual([expect.objectContaining({ liters: 30, cents: 75000, payment: 'credit' })]);
    expect(await prisma.operationEvent.count({ where: { type: 'trip.fuel.add', userId: actorIds.driver } })).toBe(1);
  });

  it('clasifica recepciones de compra con identidad del servidor, valida folio y conserva el saldo', async () => {
    const start = await latest();
    const id = randomUUID();
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone:'America/Tijuana',year:'numeric',month:'2-digit',day:'2-digit',
    }).format(new Date());
    const input = {sku:'CONTROL-INV',name:'Filtro ficticio',location:'A-01',description:'',unit:'pza' as const,minStock:2,maxStock:12};
    await command('warehouse',{type:'product.save',clientId:id,input,
      initial:{quantity:2,unitCost:45,occurredOn:date,supplier:'',receiptReference:''}});
    const purchase = {type:'stock.add',id,input:{kind:'purchase',quantity:6,unitCost:50,occurredOn:date,supplier:'Proveedor de prueba',receiptReference:'INV-C-001'}} as const;
    await command('driver',purchase,403);
    await command('warehouse',{...purchase,input:{...purchase.input,receiptReference:''}},400);
    await command('warehouse',purchase);
    await command('warehouse',{...purchase,input:{...purchase.input,supplier:'  proveedor de prueba  ',receiptReference:'inv-c-001'}},400);
    const after = await latest();
    const saved = after.catalogs.products.find(x=>x.id===id);
    expect(saved?.entries.map(e=>[e.kind,e.quantity,e.unitCost,e.actor?.id])).toEqual([
      ['opening',2,45,actorIds.warehouse],['purchase',6,50,actorIds.warehouse],
    ]);
    expect(availableStock(saved!,after.workbench.orders)).toBe(8);
    expect(after.revision).toBe(start.revision+2);
    expect((await latest('driver')).catalogs.products).not.toContainEqual(expect.objectContaining({id}));
  });
});
