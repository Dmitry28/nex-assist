import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import appConfig from './config/app.config';
import { validationSchema } from './config/validation.schema';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { HealthModule } from './modules/health/health.module';
import { AvByModule } from './modules/av-by/av-by.module';
import { BamperModule } from './modules/bamper/bamper.module';
import { IdriverModule } from './modules/idriver/idriver.module';
import { RazborfModule } from './modules/razborf/razborf.module';
import { BidCarsModule } from './modules/bid-cars/bid-cars.module';
import { GhbModule } from './modules/ghb/ghb.module';
import { KufarModule } from './modules/kufar/kufar.module';
import { KufarRentFlatModule } from './modules/kufar-rent-flat/kufar-rent-flat.module';
import { KufarRentLongModule } from './modules/kufar-rent-long/kufar-rent-long.module';
import { LandAuctionsModule } from './modules/land-auctions/land-auctions.module';
import { MostyJobsModule } from './modules/mosty-jobs/mosty-jobs.module';
import { PogoranyModule } from './modules/pogorany/pogorany.module';
import { RealtModule } from './modules/realt/realt.module';
import { FlatsSaleModule } from './modules/flats-sale/flats-sale.module';
import { TownhousesModule } from './modules/townhouses/townhouses.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      envFilePath: [`.env.${process.env.NODE_ENV ?? 'development'}`, '.env'],
      load: [appConfig],
      validationSchema,
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
    }),

    // Rate limiting — configurable via THROTTLE_TTL / THROTTLE_LIMIT env vars
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.getOrThrow<number>('app.throttleTtl'),
          limit: config.getOrThrow<number>('app.throttleLimit'),
        },
      ],
    }),

    // Cron job scheduler
    ScheduleModule.forRoot(),

    // Shared infrastructure (global: SnapshotService available everywhere)
    CommonModule,

    // Feature modules
    HealthModule,
    LandAuctionsModule,
    BidCarsModule,
    KufarModule,
    KufarRentFlatModule,
    KufarRentLongModule,
    RealtModule,
    AvByModule,
    BamperModule,
    IdriverModule,
    RazborfModule,
    PogoranyModule,
    TownhousesModule,
    FlatsSaleModule,
    GhbModule,
    MostyJobsModule,
  ],
  providers: [
    // Global validation
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    },
    // Global rate limiting
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Global exception filter
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Global response envelope
    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
  ],
})
export class AppModule {}
