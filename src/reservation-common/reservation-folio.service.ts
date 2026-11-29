import { ConflictException, Injectable } from '@nestjs/common';

import type { Prisma } from '../generated/prisma/index.js';

// ==================================================
// FOLIO CONFIGURATION
// ==================================================

const CANCUN_TIME_ZONE = 'America/Cancun';
const MAX_MONTHLY_SEQUENCE = 9999;
const RESERVATION_FOLIO_PREFIX = 'GS';

// ==================================================
// SERVICE
// ==================================================

@Injectable()
export class ReservationFolioService {
  // ==================================================
  // GENERATE NEXT FOLIO
  // ==================================================

  async generateNextFolio(tx: Prisma.TransactionClient): Promise<string> {
    const period = this.getCancunPeriod();

    // ==================================================
    // GET NEXT MONTHLY SEQUENCE
    // ==================================================

    const counter = await tx.reservationFolioCounter.upsert({
      where: {
        period,
      },

      create: {
        period,
        sequence: 1,
      },

      update: {
        sequence: {
          increment: 1,
        },
      },

      select: {
        sequence: true,
      },
    });

    // ==================================================
    // VALIDATE MONTHLY LIMIT
    // ==================================================

    if (counter.sequence > MAX_MONTHLY_SEQUENCE) {
      throw new ConflictException('Monthly reservation folio limit reached');
    }

    // ==================================================
    // BUILD FOLIO
    // ==================================================

    return this.buildFolio(period, counter.sequence);
  }

  // ==================================================
  // GET CURRENT PERIOD IN CANCUN
  // ==================================================

  private getCancunPeriod(): string {
    const dateParts = new Intl.DateTimeFormat('en-US', {
      timeZone: CANCUN_TIME_ZONE,
      year: '2-digit',
      month: '2-digit',
    }).formatToParts(new Date());

    const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
      dateParts.find((part) => part.type === type)?.value ?? '';

    return `${getPart('year')}${getPart('month')}`;
  }

  // ==================================================
  // BUILD RESERVATION FOLIO
  // ==================================================

  private buildFolio(period: string, sequence: number): string {
    const consecutive = sequence.toString().padStart(4, '0');

    return `${RESERVATION_FOLIO_PREFIX}-${period}-${consecutive}`;
  }
}
