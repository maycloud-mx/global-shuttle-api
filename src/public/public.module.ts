import { Module } from '@nestjs/common';
import { PublicCatalogController } from './public-catalogs/public-catalog.controller.js';
import { PublicCatalogService } from './public-catalogs/public-catalog.service.js';
import { PublicQuotationController } from './public-quote/public-quotation.controller.js';
import { PublicQuotationService } from './public-quote/public-quotation.service.js';

@Module({
  controllers: [PublicCatalogController, PublicQuotationController],
  providers: [PublicCatalogService, PublicQuotationService],
})
export class PublicModule {}
