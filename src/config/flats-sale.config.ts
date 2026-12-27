import { registerAs } from '@nestjs/config';

/** Namespaced config — access via ConfigService.get('flatsSale.*'). */
export default registerAs('flatsSale', () => ({
  chatId: process.env.TELEGRAM_FLATS_SALE_CHAT_ID,
}));
