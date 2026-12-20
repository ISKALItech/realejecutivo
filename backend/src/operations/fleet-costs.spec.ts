import {
  applyCommand,
  budgetCosts,
  quoteScenario,
  defaultCatalogs,
  type AuthUser,
  type CostPlanInput,
  type OperationsState,
} from '@real-ejecutivo/domain';
import { parseEnvelope } from './command-schema';
import { OperationsService } from './operations.service';
import { PrismaService } from '../database/prisma.service';
import { randomUUID } from 'node:crypto';
const admin: AuthUser = {
  id: 'a',
  name: 'Admin',
  username: 'admin',
  role: 'ADMIN',
};
const driver: AuthUser = { ...admin, id: 'd', role: 'DRIVER' };
const catalogs = defaultCatalogs();
const state: OperationsState = {
  catalogs,
  workbench: { orders: [], requests: [] },
  trips: [],
};
const input: CostPlanInput = {
  unitId: catalogs.vehicles[0].id,
  month: '2026-12',
  plannedKm: 5000,
  depreciationCents: 1000000,
  insurancePermitsCents: 500000,
  fixedPayrollCents: 500000,
  adminCents: 250000,
  otherFixedCents: 250000,
  tiresCentsPerKm: 50,
  maintenanceCentsPerKm: 100,
  fuelType: 'diesel',
  targetKmPerLiter: 4,
};
describe('plan de costos de flota', () => {
  it('valida servidor, permisos, unidad, mes y conserva planes de otros meses', () => {
    const command = { type: 'cost.plan.save' as const, input };
    expect(
      parseEnvelope({ commandId: randomUUID(), revision: 0, command }).command,
    ).toEqual(command);
    expect(() => applyCommand(state, driver, command, 1)).toThrow('perfil');
    expect(() =>
      applyCommand(
        state,
        admin,
        { ...command, input: { ...input, unitId: 'unknown' } },
        1,
      ),
    ).toThrow('unidad');
    expect(() =>
      applyCommand(
        state,
        admin,
        { ...command, input: { ...input, plannedKm: 0 } },
        1,
      ),
    ).toThrow('Revisa');
    const a = applyCommand(state, admin, command, 1);
    const b = applyCommand(
      a,
      admin,
      { ...command, input: { ...input, month: '2027-01' } },
      2,
    );
    const c = applyCommand(
      b,
      admin,
      { ...command, input: { ...input, plannedKm: 6000 } },
      3,
    );
    expect(c.costPlans).toHaveLength(2);
    expect(c.costPlans?.find((p) => p.month === '2026-12')).toMatchObject({
      plannedKm: 6000,
      revision: 3,
      savedBy: 'Admin',
    });
    expect(a.costPlans?.[0].plannedKm).toBe(5000);
  });
  it('oculta presupuestos de todos los roles no administrativos', async () => {
    const saved = applyCommand(
      state,
      admin,
      { type: 'cost.plan.save', input },
      1,
    );
    const service = new OperationsService({
      operationDraft: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService);
    jest
      .spyOn(service, 'initialize')
      .mockResolvedValue({
        data: JSON.parse(JSON.stringify(saved)),
        revision: 1,
        imported: false,
        id: 1,
        updatedAt: new Date(),
      } as Awaited<ReturnType<typeof service.initialize>>);
    expect((await service.snapshot(admin)).costPlans).toHaveLength(1);
    for (const role of ['DRIVER', 'LEAD_MECHANIC', 'WAREHOUSE_CLERK'] as const)
      expect(
        (await service.snapshot({ ...driver, role })).costPlans,
      ).toBeUndefined();
  });
  it('calcula cuota fija, reservas y precio con comisión sobre venta, no sobre costo', () => {
    expect(budgetCosts(input)).toEqual({
      monthlyFixed: 2500000,
      fixedPerKm: 500,
      reservePerKm: 150,
      additionalPerKm: 650,
    });
    const q = quoteScenario(input, {
      km: 600,
      fuelCentsPerKm: 625,
      expensesCents: 90000,
      commissionPct: 16,
      targetMarginPct: 20,
    });
    expect(q.nonCommission).toBe(855000);
    expect(q.breakEven).toBe(Math.ceil(855000 / 0.84));
    expect(q.suggested).toBe(Math.ceil(855000 / 0.64));
    expect(() =>
      quoteScenario(input, {
        km: 600,
        fuelCentsPerKm: 625,
        expensesCents: 90000,
        commissionPct: 90,
        targetMarginPct: 20,
      }),
    ).toThrow('100%');
  });
});
