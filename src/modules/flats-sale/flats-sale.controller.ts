import { Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { FlatsSaleResult } from './dto/flat-listing.dto';
import { FlatsSaleService } from './flats-sale.service';

@ApiTags('flats-sale')
@Controller('flats-sale')
export class FlatsSaleController {
  constructor(private readonly service: FlatsSaleService) {}

  /** POST /api/v1/flats-sale/run — trigger a scrape cycle immediately. */
  @Post('run')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ApiKeyGuard)
  @ApiSecurity('X-Api-Key')
  @ApiOperation({ summary: 'Trigger a scrape of Grodno flats for sale' })
  @ApiResponse({ status: 200, type: FlatsSaleResult })
  @ApiResponse({ status: 401, description: 'Invalid or missing API key' })
  @ApiResponse({ status: 409, description: 'Scrape already in progress' })
  async run(): Promise<FlatsSaleResult> {
    return this.service.run();
  }
}
