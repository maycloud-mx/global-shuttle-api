import { Module } from '@nestjs/common';

import { ReservationFolioService } from './reservation-folio.service.js';

@Module({
  providers: [ReservationFolioService],

  exports: [ReservationFolioService],
})
export class ReservationCommonModule {}
