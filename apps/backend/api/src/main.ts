import './load-env';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import helmet from 'helmet';
import type { Server } from 'node:http';
import { AppModule } from './app/app.module';
import { isOriginAllowed } from './app/common/utils/domains';
import { AppConfigService } from './app/config/app-config.service';
import { VoiceGateway } from './app/voice/voice.gateway';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(AppConfigService);

  const trust = config.trustProxy;
  app.set('trust proxy', trust === 'true' ? true : trust === 'false' ? false : /^\d+$/.test(trust) ? Number(trust) : trust);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // Small JSON bodies only; file uploads go through multer with their own limits.
  app.useBodyParser('json', { limit: '256kb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '64kb' });

  // Admin routes: only the admin app. Public routes: any site (validated per agent via
  // Origin + signed session tokens). No cookies are used, so credentials stay disabled.
  app.enableCors((req: Request, callback: (err: Error | null, options: CorsOptions) => void) => {
    const origin = req.header('origin');
    const isAdmin = req.path.startsWith('/api/admin');
    const allowed = isAdmin ? isOriginAllowed(origin, config.adminOrigins) : true;
    callback(null, {
      origin: allowed ? origin || false : false,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: false,
      maxAge: 600,
    });
  });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, stopAtFirstError: false }),
  );
  app.enableShutdownHooks();

  app.get(VoiceGateway).attach(app.getHttpServer() as Server);
  await app.listen(config.port);

  // Set when Nx waits for this server to be ready
  if (process.env.NX_READY_SIGNAL_SOCKET) {
    try {
      // Function keeps TypeScript and bundlers from rewriting or bundling the import
      const load = new Function('s', 'return import(s)') as (
        s: string,
      ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
      (await load('@nx/js/ready-signal')).emitReadySignal(app.getHttpServer());
    } catch {
      // @nx/js isn't installed
    }
  }
  Logger.log(`API running on http://localhost:${config.port}/api`, 'Bootstrap');
}

bootstrap();
