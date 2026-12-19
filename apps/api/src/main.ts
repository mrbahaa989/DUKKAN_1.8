import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  if ((process.env.OFFLINE_GRANT_SECRET ?? '').length < 32) throw new Error('OFFLINE_GRANT_SECRET must contain at least 32 random characters');
  const app = await NestFactory.create(AppModule, { cors: { origin: process.env.CORS_ORIGIN?.split(',') ?? false, credentials: true } });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3100), '0.0.0.0');
}
bootstrap();
