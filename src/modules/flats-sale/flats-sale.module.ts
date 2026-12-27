import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScrapingModule } from '../../common/scraping/scraping.module';
import flatsSaleConfig from '../../config/flats-sale.config';
import { KufarParserService } from '../kufar/kufar-parser.service';
import { RealtParserService } from '../realt/realt-parser.service';
import { TelegramModule } from '../telegram/telegram.module';
import { FlatsSaleNotifierService } from './flats-sale-notifier.service';
import { FlatsSaleController } from './flats-sale.controller';
import { FlatsSaleService } from './flats-sale.service';

/** The parsers are stateless, so they are provided directly — same as in TownhousesModule. */
@Module({
  imports: [ConfigModule.forFeature(flatsSaleConfig), ScrapingModule, TelegramModule],
  controllers: [FlatsSaleController],
  providers: [FlatsSaleService, FlatsSaleNotifierService, KufarParserService, RealtParserService],
})
export class FlatsSaleModule {}
