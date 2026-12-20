import { z } from 'zod';
import type { Command } from '@real-ejecutivo/domain';

const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9:._-]+$/);
const text = z.string().max(4000);
const short = z.string().max(150);
const amount = z.number().finite().nonnegative().max(1e9);
const integer = amount.int();
const record = z
  .record(id, z.enum(['good', 'fault']))
  .refine((v) => Object.keys(v).length <= 300);
const material = z
  .object({ id, productId: id, quantity: amount, unitCost: amount.optional() })
  .strict();
export const formSchema = z
  .object({
    busId: z.string().max(100),
    sourceRequestId: id.optional(),
    assignee: z
      .object({ kind: z.enum(['employee', 'supplier']), id, name: short })
      .strict()
      .optional(),
    estimatedCompletion: z.string().max(10).optional(),
    orderedParts: z
      .array(
        z
          .object({
            partId: id,
            identifier: short,
            name: short,
            supplier: short,
            quantity: integer,
            unitCost: amount,
          })
          .strict(),
      )
      .max(300)
      .optional(),
    priority: z.enum(['Normal', 'Alta', 'Urgente']),
    reason: text,
    scheduledDate: z.string().max(10),
    odometer: z.string().max(16),
    services: z
      .array(
        z
          .object({
            id,
            catalogId: id,
            maintenanceType: z.enum(['preventive', 'corrective']).optional(),
            freeText: z.boolean().optional(),
            name: short,
            category: short,
            hours: amount,
            assignee: short,
            instructions: text,
            materials: z.array(material).max(300),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
const entry = z
  .object({
    quantity: amount,
    unitCost: amount,
    occurredOn: z.string().max(10),
    supplier: short,
    receiptReference: short,
  })
  .strict();
const vehicle = z
  .object({
    fleetNumber: z.string().min(1).max(30),
    type: z.enum(['bus', 'truck']),
    brand: z.string().max(80),
    model: z.string().max(80),
    plate: z.string().max(30),
    vin: z.string().max(17),
    year: z.number().int().nullable(),
    odometer: integer,
    note: text,
  })
  .strict();
const review = z
  .object({
    name: short,
    description: text,
    frequency: z.enum(['days', 'yearly', 'trip']),
    intervalDays: integer.nullable(),
    aspects: z
      .array(z.object({ id, text: z.string().max(300) }).strict())
      .max(300),
  })
  .strict();
const client = { id: id.optional(), clientId: id };
const commandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('cost.plan.save'),
    input: z.object({
      unitId: id,
      month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
      plannedKm: z.number().int().min(1).max(100000),
      depreciationCents: z.number().int().min(0).max(100000000),
      insurancePermitsCents: z.number().int().min(0).max(100000000),
      fixedPayrollCents: z.number().int().min(0).max(100000000),
      adminCents: z.number().int().min(0).max(100000000),
      otherFixedCents: z.number().int().min(0).max(100000000),
      tiresCentsPerKm: z.number().int().min(0).max(100000),
      maintenanceCentsPerKm: z.number().int().min(0).max(100000),
      fuelType: z.enum(['diesel','gasoline']),
      targetKmPerLiter: z.number().positive().max(100),
    }).strict(),
  }).strict(),
  z
    .object({
      type: z.literal('workshop.save'),
      change: z.discriminatedUnion('entity', [
        z
          .object({
            entity: z.literal('supplier'),
            value: z
              .object({
                id,
                name: short,
                kind: z.enum(['service', 'materials']),
                service: short,
                location: short,
                phone: short,
                officePhone: short,
                email: short,
                notes: text,
                active: z.boolean(),
              })
              .strict(),
          })
          .strict(),
        z
          .object({
            entity: z.literal('employee'),
            value: z
              .object({
                id,
                name: short,
                position: short,
                phone: short,
                active: z.boolean(),
              })
              .strict(),
          })
          .strict(),
        z
          .object({
            entity: z.literal('part'),
            value: z
              .object({
                id,
                identifier: short,
                name: short,
                supplierId: id,
                cost: amount.multipleOf(0.01),
                notes: text,
                vehicleIds: z.array(id).min(1).max(1000),
                active: z.boolean(),
              })
              .strict(),
          })
          .strict(),
        z
          .object({
            entity: z.literal('article'),
            value: z
              .object({
                id,
                busId: id,
                name: short,
                category: z.enum([
                  'Herramienta',
                  'Producto de limpieza',
                  'Inventario',
                ]),
                quantity: integer,
                active: z.boolean(),
              })
              .strict(),
            reason: text,
          })
          .strict(),
        z
          .object({
            entity: z.literal('historical'),
            value: z
              .object({
                id,
                busId: id,
                date: z.string().max(10),
                description: text,
                provider: short,
                cost: amount.nullable(),
                odometer: integer.nullable(),
                notes: text,
              })
              .strict(),
          })
          .strict(),
      ]),
    })
    .strict(),
  z
    .object({
      type: z.literal('parts.confirm'),
      id,
      lines: z
        .array(
          z
            .object({
              partId: id,
              received: integer,
              delivered: integer,
              returned: integer,
            })
            .strict(),
        )
        .max(300),
      notes: text,
    })
    .strict(),
  z
    .object({ type: z.literal('vehicle.save'), input: vehicle, ...client })
    .strict(),
  z
    .object({
      type: z.literal('product.save'),
      input: z
        .object({
          sku: z.string().max(40),
          name: short,
          description: text,
          unit: z.enum(['pza', 'L']),
          location: z.string().max(120).optional(),
          minStock: amount.nullable().optional(),
          maxStock: amount.nullable().optional(),
        })
        .strict(),
      initial: entry,
      ...client,
    })
    .strict(),
  z
    .object({
      type: z.literal('stock.count'),
      id,
      input: z
        .object({
          expected: z.number().finite(),
          counted: amount,
          reason: z.string().max(500),
        })
        .strict(),
    })
    .strict(),
  z.object({ type: z.literal('stock.add'), id, input: entry.extend({kind: z.enum(['purchase','other']).optional(), reason:z.string().trim().max(300).optional()}).strict() }).strict(),
  z
    .object({
      type: z.literal('service.save'),
      input: z
        .object({
          name: short,
          category: short,
          maintenanceType: z.enum(['preventive', 'corrective']).optional(),
          hours: amount,
          description: text,
          compatibleVehicleIds: z.array(id).max(1000),
          materials: z
            .array(z.object({ productId: id, quantity: amount }).strict())
            .max(300),
        })
        .strict(),
      ...client,
    })
    .strict(),
  z
    .object({ type: z.literal('review.save'), input: review, ...client })
    .strict(),
  z
    .object({
      type: z.literal('request.create'),
      input: z
        .object({
          busId: id,
          title: z.string().max(120),
          reportKind: z.enum(['Golpe', 'Falla']).optional(),
          createServiceRequest: z.boolean().optional(),
          sourceIncidentId: id.optional(),
          description: z.string().max(2000),
          odometer: z.string().max(16),
        })
        .strict(),
      clientId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      type: z.literal('request.reject'),
      id,
      reason: z.string().max(2000),
    })
    .strict(),
  z
    .object({
      type: z.literal('order.create'),
      form: formSchema,
      clientId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      type: z.literal('order.change'),
      id,
      action: z.enum(['start', 'pause', 'resume']),
      notes: text,
    })
    .strict(),
  z
    .object({
      type: z.literal('order.finish'),
      id,
      input: z
        .object({
          date: z.string().max(10),
          odometer: integer,
          performedServiceIds: z.array(id).max(100),
          authorizeCirculation: z.boolean().optional(),
          supplyVarianceReason: z.string().max(2000).optional(),
          unperformedReasons: z.record(id, text),
          notes: text,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('materials.confirm'),
      id,
      totals: z
        .array(
          z
            .object({ productId: id, delivered: amount, returned: amount })
            .strict(),
        )
        .max(300),
      notes: text,
    })
    .strict(),
  z
    .object({
      type: z.literal('caf.correct'),
      vehicleId: id,
      input: z
        .object({
          date: z.string().max(10),
          odometer: integer,
          reason: text,
          confirmed: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('review.record'),
      vehicleId: id,
      templateId: id,
      input: z
        .object({ date: z.string().max(10), answers: record, notes: text })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('damage.add'),
      vehicleId: id,
      input: z
        .object({
          kind: z.enum(['Golpe', 'Incidencia', 'Falla']),
          responsible: short.optional(),
          area: short,
          description: text,
          date: z.string().max(10),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('incident.resolve'),
      vehicleId: id,
      sourceId: id,
      notes: text,
      orderId: z.string().max(100),
    })
    .strict(),
  z
    .object({
      type: z.literal('trip.start'),
      input: z
        .object({
          busId: id,
          departureDate: z.string().max(10),
          returnDate: z.string().max(10),
          detail: z
            .object({
              destination: z.string().trim().min(1).max(120),
              folio: z.string().max(80),
            })
            .strict()
            .optional(),
        })
        .strict(),
      clientId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      type: z.literal('trip.submit'),
      id,
      stage: z.enum(['pre', 'post']),
      answers: record,
      notes: z.string().max(2000),
      templateId: id.optional(),
      odometer: z.number().int().min(0).max(1_000_000_000).optional(),
      articleCounts: z.record(id, integer).optional(),
      faultDetails: z.record(id, z.object({
        severity: z.enum(['minor', 'attention', 'critical']),
        description: z.string().trim().min(1).max(500),
      }).strict()).optional(),
      faultActions: z
        .record(id, z.enum(['report', 'request', 'damage']))
        .optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('trip.fuel.add'),
      id,
      loadId: z.string().uuid(),
      input: z
        .object({
          fueledAt: z.string().datetime({ offset: true }),
          fuelType: z.enum(['diesel', 'gasoline']),
          receipt: z.string().trim().max(100),
          odometer: z.number().int().min(0).max(1_000_000_000),
          liters: z.number().min(0.001).max(2000),
          cents: z.number().int().min(1).max(100_000_000),
          station: z.string().trim().min(1).max(120),
          payment: z.enum(['cash', 'credit']),
          fullTank: z.boolean(),
          advanceOwner: z.literal('primary').optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('trip.fuel.review'),
      id,
      loadId: z.string().uuid(),
      status: z.enum(['verified', 'observed', 'void']),
      note: z.string().trim().max(400),
      receipt: z.string().trim().max(100).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('trip.settle'),
      id,
      input: z
        .object({
          startKm: z.number().int().min(0).max(1_000_000_000),
          endKm: z.number().int().min(0).max(1_000_000_000),
          advanceCents: z.number().int().min(0).max(100_000_000),
          tripValueCents: z.number().int().min(1).max(100_000_000),
          operatorRateBps: z.number().int().min(0).max(10_000),
          secondOperator: z
            .object({
              name: z.string().trim().min(1).max(120),
              rateBps: z.number().int().min(0).max(10_000),
              advanceCents: z.number().int().min(0).max(100_000_000),
            })
            .strict()
            .optional(),
          expenses: z
            .array(
              z
                .object({
                  category: z.enum([
                    'Casetas',
                    'Alimentos',
                    'Hospedaje',
                    'Estacionamiento',
                    'Otros',
                  ]),
                  cents: z.number().int().min(1).max(100_000_000),
                  note: z.string().max(200),
                  advanceOwner: z.enum(['primary', 'secondary']).optional(),
                })
                .strict(),
            )
            .max(30),
          fuel: z
            .array(
              z
                .object({
                  odometer: z.number().int().min(0).max(1_000_000_000),
                  liters: z.number().min(0.001).max(2000),
                  cents: z.number().int().min(1).max(100_000_000),
                  station: z.string().trim().min(1).max(120),
                  payment: z.enum(['cash', 'credit']),
                  fullTank: z.boolean(),
                  advanceOwner: z.enum(['primary', 'secondary']).optional(),
                })
                .strict(),
            )
            .max(30),
        })
        .strict(),
    })
    .strict(),
  z
    .object({ type: z.literal('trip.close'), id, notes: z.string().max(2000) })
    .strict(),
  z.object({ type: z.literal('draft.save'), form: formSchema }).strict(),
  z
    .object({
      type: z.literal('external.record'),
      vehicleId: id,
      input: z
        .object({
          kind: z.enum(['external', 'roadside']).default('external'),
          date: z.string().max(10),
          description: text,
          provider: short,
          providerId: id.optional(),
          orderId: id.optional(),
          materialsCost: amount.multipleOf(0.01).default(0),
          laborCost: amount.multipleOf(0.01),
          notes: text,
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('circulation.decide'),
      vehicleId: id,
      status: z.enum(['authorized', 'unauthorized', 'unevaluated']),
    })
    .strict(),
]);
export const envelopeSchema = z
  .object({
    commandId: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    command: commandSchema,
  })
  .strict();
export function parseEnvelope(body: unknown): {
  commandId: string;
  revision: number;
  command: Command;
} {
  return envelopeSchema.parse(body);
}
