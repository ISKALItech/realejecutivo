import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Post,
  Query,
  StreamableFile,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OperationsService } from './operations.service';

@Controller('api/operations')
@UseGuards(AuthGuard)
export class OperationsController {
  constructor(
    private readonly operations: OperationsService,
    private readonly config: ConfigService,
  ) {}
  private origin(request: AuthenticatedRequest) {
    const allowed = String(
      this.config.get('FRONTEND_ORIGINS') ??
        'http://127.0.0.1:5173,http://localhost:5173',
    )
      .split(',')
      .map((v) => v.trim());
    if (!request.headers.origin || !allowed.includes(request.headers.origin))
      throw new ForbiddenException('Origen no permitido.');
  }
  @Get()
  @Header('Cache-Control', 'no-store')
  snapshot(@Req() request: AuthenticatedRequest) {
    return this.operations.snapshot(request.auth.user);
  }
  @Get('trips/:id/incidents')
  @Header('Cache-Control', 'no-store')
  incidents(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.operations.tripIncidents(request.auth.user, id);
  }
  @Get('damage-photos')
  @Header('Cache-Control', 'private, no-store')
  photos(
    @Req() request: AuthenticatedRequest,
    @Query('tripId') tripId?: string,
    @Query('unitId') unitId?: string,
    @Query('sourceId') sourceId?: string,
    @Query('cursor') cursor?: string,
    @Query('driver') driver?: string,
  ) {
    return this.operations.listPhotos(request.auth.user, {
      tripId,
      unitId,
      sourceId,
      cursor,
      driver,
    });
  }
  @Get('damage-photos/:id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cross-Origin-Resource-Policy', 'same-origin')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  async photo(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('tripId') tripId?: string,
    @Query('unitId') unitId?: string,
  ) {
    const photo = await this.operations.getPhoto(request.auth.user, id, {
      tripId,
      unitId,
    });
    return new StreamableFile(photo.content, { type: 'image/jpeg' });
  }
  @Post('damage-photos')
  @Header('Cache-Control', 'private, no-store')
  addPhoto(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    this.origin(request);
    return this.operations.addPhoto(request.auth.user, body);
  }
  @Post('commands')
  @Header('Cache-Control', 'no-store')
  command(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    this.origin(request);
    return this.operations.execute(request.auth.user, body);
  }
  @Post('import')
  @Header('Cache-Control', 'no-store')
  import(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    this.origin(request);
    return this.operations.importLegacy(request.auth.user, body);
  }
}
