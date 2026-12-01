import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  if (!process.env.FRONTEND_ORIGINS && process.env.RENDER_EXTERNAL_URL)
    process.env.FRONTEND_ORIGINS = new URL(process.env.RENDER_EXTERNAL_URL).origin;

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '2mb' });
  app.enableShutdownHooks();

  const frontendDist = process.env.FRONTEND_DIST;
  if (frontendDist) {
    const directory = resolve(frontendDist);
    await access(resolve(directory, 'index.html'));
    app.useStaticAssets(directory);
  }

  // En desarrollo, Vite redirige /api al backend; la cookie se mantiene en el mismo origen.
  // No exponer directamente el servidor de desarrollo a la red.
  await app.listen(process.env.PORT ?? 3000, process.env.HOST ?? '127.0.0.1');
}
void bootstrap();
