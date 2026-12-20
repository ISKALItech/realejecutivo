import { randomUUID } from 'node:crypto';
import {
  addDamage,
  applyCommand,
  defaultCatalogs,
  type AuthUser,
  type OperationsState,
} from '@real-ejecutivo/domain';
import { decodePhoto, photoSource, photoUnit } from './damage-photo';

const driver: AuthUser = {
  id: 'd1',
  username: 'd1',
  name: 'Chofer 1',
  role: 'DRIVER',
};
const admin: AuthUser = {
  id: 'admin',
  username: 'admin',
  name: 'Admin',
  role: 'ADMIN',
};

function journey() {
  const catalogs = defaultCatalogs();
  const busId = catalogs.vehicles[0].id;
  const tripId = randomUUID();
  const base: OperationsState = {
    catalogs,
    workbench: { requests: [], orders: [] },
    trips: [],
  };
  const state = applyCommand(
    base,
    driver,
    {
      type: 'trip.start',
      clientId: tripId,
      input: { busId, departureDate: '2026-12-01', returnDate: '2026-12-02' },
    },
    1,
  );
  state.workbench = addDamage(state.workbench, admin, busId, {
    kind: 'Golpe',
    area: 'Costado',
    description: 'Golpe previo',
    date: '2026-01-01',
  });
  const sourceId = `damage:${state.workbench.fleet!.damages[0].id}`;
  return { busId, tripId, sourceId, state };
}

describe('evidencia de daños', () => {
  it('solo autoriza a un chofer desde su propio viaje y a personal autorizado por unidad', () => {
    const { state, tripId, busId } = journey();
    expect(photoUnit(state, driver, { tripId }).unitId).toBe(busId);
    expect(photoUnit(state, admin, { unitId: busId }).unitId).toBe(busId);
    expect(() => photoUnit(state, driver, { unitId: busId })).toThrow('propio');
    expect(() => photoUnit(state, { ...driver, id: 'd2' }, { tripId })).toThrow(
      'no disponible',
    );
    expect(() =>
      photoUnit(
        state,
        { ...admin, role: 'WAREHOUSE_CLERK' },
        { unitId: busId },
      ),
    ).toThrow('perfil');
  });

  it('verifica que el golpe pertenezca a la unidad y bloquea fotos del chofer después de la aprobación', () => {
    const { state, tripId, busId, sourceId } = journey();
    expect(
      photoSource(state, driver, { tripId, sourceId, base64: '' }).unitId,
    ).toBe(busId);
    expect(() =>
      photoSource(state, driver, {
        tripId,
        sourceId: 'damage:another-unit',
        base64: '',
      }),
    ).toThrow('Golpe');
    state.trips[0].closedAt = new Date().toISOString();
    expect(() =>
      photoSource(state, driver, { tripId, sourceId, base64: '' }),
    ).toThrow('Post aprobado');
    expect(
      photoSource(state, admin, { unitId: busId, sourceId, base64: '' }).source
        .title,
    ).toContain('Golpe previo');
  });

  it('acepta evidencia de fallas verificadas de un viaje propio', () => {
    const { state, tripId } = journey();
    const template = state.catalogs.reviews.find((r) => r.id === 'trip')!;
    template.aspects = [{ id: 'door', text: 'Puerta' }];
    const next = applyCommand(state, driver, {
      type: 'trip.submit', id: tripId, stage: 'pre', templateId: template.id,
      answers: { door: 'fault' }, notes: '',
      faultDetails: { door: { severity: 'critical', description: 'Puerta no cierra' } },
    }, 2);
    const sourceId = `trip:${tripId}:pre:door`;
    expect(photoSource(next, driver, { tripId, sourceId, base64: '' }).source.title).toBe('Falla · Puerta');
    const foreignId = randomUUID();
    next.trips.push({ ...next.trips[0], id: foreignId, driverId: 'other' });
    expect(() => photoSource(next, driver, { tripId, sourceId: `trip:${foreignId}:pre:door`, base64: '' })).toThrow('tu viaje');
  });

  it('rechaza datos que no son JPEG y tamaños superiores al límite', () => {
    expect(() =>
      decodePhoto(Buffer.from('<svg></svg>').toString('base64')),
    ).toThrow('JPEG');
    expect(() =>
      decodePhoto(Buffer.alloc(1_048_577).toString('base64')),
    ).toThrow('1 MB');
  });
});
