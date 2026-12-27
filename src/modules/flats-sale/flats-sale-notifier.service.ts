import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { InputMediaPhoto } from 'node-telegram-bot-api';
import { QuietSummaryService } from '../../common/quiet-summary.service';
import { escapeHtml, TELEGRAM_MEDIA_GROUP_LIMIT, truncateText } from '../../common/utils/telegram';
import { TelegramService } from '../telegram/telegram.service';
import type { FlatsSaleResult } from './dto/flat-listing.dto';
import { buildNewCaption, buildPriceChangeCaption, buildSummary } from './flats-sale-format';

@Injectable()
export class FlatsSaleNotifierService {
  private readonly logger = new Logger(FlatsSaleNotifierService.name);
  private readonly chatId: string;

  constructor(
    private readonly telegram: TelegramService,
    private readonly quiet: QuietSummaryService,
    config: ConfigService,
  ) {
    this.chatId = config.get<string>('flatsSale.chatId') ?? '';
  }

  get isEnabled(): boolean {
    return this.chatId !== '';
  }

  /**
   * Sends the summary, then one message per listing.
   * Returns the delivered uids, or null when the summary itself did not get through.
   */
  async notify(result: FlatsSaleResult): Promise<Set<string> | null> {
    const { sources, newListings, priceChanges } = result;
    const { delivered } = await this.quiet.sendSummary({
      module: 'flats-sale',
      hasChanges:
        newListings.length > 0 ||
        priceChanges.length > 0 ||
        sources.some(s => s.failed || s.isBaseline),
      summary: buildSummary(result),
      send: text => this.telegram.sendMessage(this.chatId, text),
    });
    if (!delivered) {
      this.logger.error('Summary was not delivered — nothing is saved, next run retries');
      return null;
    }

    const messages = [
      ...newListings.map(listing => ({ listing, caption: buildNewCaption(listing) })),
      ...priceChanges.map(change => ({
        listing: change.listing,
        caption: buildPriceChangeCaption(change),
      })),
    ];
    const notified = new Set<string>();
    for (const { listing, caption } of messages) {
      if (await this.send(caption, listing.images)) notified.add(listing.uid);
    }
    return notified;
  }

  async notifyError(message: string): Promise<void> {
    if (!this.isEnabled) return;
    await this.telegram.sendMessage(
      this.chatId,
      `⚠️ Ошибка мониторинга квартир:\n<code>${escapeHtml(message)}</code>`,
    );
  }

  private send(text: string, images: string[]): Promise<boolean> {
    const caption = truncateText(text);
    const photos = images.slice(0, TELEGRAM_MEDIA_GROUP_LIMIT);
    if (photos.length === 0) return this.telegram.sendMessage(this.chatId, caption);
    if (photos.length === 1) return this.telegram.sendPhoto(this.chatId, photos[0], caption);

    const [first, ...rest] = photos.map((media): InputMediaPhoto => ({ type: 'photo', media }));
    return this.telegram.sendMediaGroup(this.chatId, [
      { ...first, caption, parse_mode: 'HTML' },
      ...rest,
    ]);
  }
}
