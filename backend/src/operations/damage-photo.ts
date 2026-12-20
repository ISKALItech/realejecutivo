import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  vehicleIncidents,
  type AuthUser,
  type OperationsState,
} from '@real-ejecutivo/domain';
import { z } from 'zod';

export const photoContextSchema = z.object({
  tripId: z.string().min(1).max(100).optional(),
  unitId: z.string().min(1).max(100).optional(),
});
export const photoUploadSchema = photoContextSchema
  .extend({
    sourceId: z.string().min(1).max(400),
    base64: z
      .string()
      .max(1_398_104)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
export const isStaff = (user: AuthUser) =>
  user.role === 'ADMIN' || user.role === 'LEAD_MECHANIC';

export function photoUnit(
  state: OperationsState,
  user: AuthUser,
  context: z.infer<typeof photoContextSchema>,
) {
  if (!isStaff(user) && user.role !== 'DRIVER')
    throw new ForbiddenException(
      'Tu perfil no puede consultar evidencia del viaje.',
    );
  const trip = state.trips.find((t) => t.id === context.tripId);
  if (
    context.tripId &&
    (!trip || (user.role === 'DRIVER' && trip.driverId !== user.id))
  )
    throw new NotFoundException('Viaje no disponible.');
  if (user.role === 'DRIVER' && !trip)
    throw new NotFoundException('Consulta la evidencia desde un viaje propio.');
  const unitId = trip?.busId ?? context.unitId;
  if (!unitId || !state.catalogs.vehicles.some((v) => v.id === unitId))
    throw new NotFoundException('Unidad no disponible.');
  return { unitId, trip };
}

export const damageCanHavePhoto = (id: string) =>
  id.startsWith('damage:') || id.startsWith('trip:');

export function photoSource(
  state: OperationsState,
  user: AuthUser,
  input: z.infer<typeof photoUploadSchema>,
) {
  const { unitId, trip } = photoUnit(state, user, input);
  if (user.role === 'DRIVER' && (!trip || trip.closedAt))
    throw new ForbiddenException(
      'Un viaje con Post aprobado no admite cambios del chofer.',
    );
  const source = vehicleIncidents(unitId, state.workbench, state.trips).find(
    (i) => i.sourceId === input.sourceId,
  );
  if (!source || !damageCanHavePhoto(source.sourceId))
    throw new NotFoundException('Golpe no disponible en esta unidad.');
  const caseOfDamage = state.trips.find((t) =>
    input.sourceId.startsWith(`trip:${t.id}:`),
  );
  if (user.role === 'DRIVER' && caseOfDamage && caseOfDamage.id !== trip?.id)
    throw new ForbiddenException('Solo puedes agregar evidencia a incidencias de tu viaje.');
  const stage =
    caseOfDamage && input.sourceId.startsWith(`trip:${caseOfDamage.id}:pre:`)
      ? 'Pre trip'
      : caseOfDamage
        ? 'Post trip'
        : null;
  return { unitId, trip: caseOfDamage ?? trip, source, stage };
}

export function decodePhoto(value: string): Uint8Array<ArrayBuffer> {
  const b = Buffer.from(value, 'base64');
  if (
    b.length < 16 ||
    b.length > 1_048_576 ||
    b.toString('base64') !== value ||
    b[0] !== 255 ||
    b[1] !== 216 ||
    b[2] !== 255 ||
    b.at(-2) !== 255 ||
    b.at(-1) !== 217
  )
    throw new BadRequestException(
      'Selecciona una foto JPEG válida de hasta 1 MB.',
    );
  return Uint8Array.from(b);
}
