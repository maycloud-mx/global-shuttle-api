import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RATE_LIMIT_POLICIES } from '../../auth/rate-limit.config.js';
import { RateLimit } from '../../auth/rate-limit.decorator.js';
import { ApiMessage } from '../../http/api-message.decorator.js';
import { PublicQuoteOptionsDto } from './dto/public-quote-options.dto.js';
import { PublicQuotationService } from './public-quotation.service.js';

@Controller('public/quotes')
export class PublicQuotationController {
  constructor(
    private readonly publicQuotationService: PublicQuotationService,
  ) {}

  @Post('options')
  @HttpCode(HttpStatus.OK)
  @RateLimit(RATE_LIMIT_POLICIES.quoteOptions)
  @ApiMessage('Available quote options retrieved successfully')
  findOptions(@Body() dto: PublicQuoteOptionsDto) {
    return this.publicQuotationService.findOptions(dto);
  }
}
