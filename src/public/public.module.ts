import { Module } from '@nestjs/common';

import { ReservationCommonModule } from '../reservation-common/reservation-common.module.js';

import { PublicCatalogController } from './public-catalogs/public-catalog.controller.js';
import { PublicCatalogService } from './public-catalogs/public-catalog.service.js';

import { PublicQuotationController } from './public-quote/public-quotation.controller.js';
import { PublicQuotationService } from './public-quote/public-quotation.service.js';

import { PublicReservationsController } from './public-reservations/public-reservations.controller.js';
import { PublicReservationsService } from './public-reservations/public-reservations.service.js';

// ==================================================
// MODULE
// ==================================================

@Module({
  imports: [ReservationCommonModule],

  controllers: [
    PublicCatalogController,
    PublicQuotationController,
    PublicReservationsController,
  ],

  providers: [
    PublicCatalogService,
    PublicQuotationService,
    PublicReservationsService,
  ],
})
export class PublicModule {}
