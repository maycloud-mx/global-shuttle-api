import { BadRequestException } from '@nestjs/common';

import {
  ReservationTransferSegmentLeg,
  ReservationTransferSegmentType,
  TransferPointType,
} from '../generated/prisma/index.js';

// ==================================================
// SERVICE TYPE CONFIGURATION
// ==================================================

export const ONE_WAY_SERVICE_CODE = 'ONE_WAY';
export const ROUND_TRIP_SERVICE_CODE = 'ROUND_TRIP';

// ==================================================
// TYPES
// ==================================================

export interface ReservationSegment {
  leg: ReservationTransferSegmentLeg;
  type: ReservationTransferSegmentType;
}

// ==================================================
// VALIDATE SERVICE TYPE
// ==================================================

export function validateReservationServiceType(serviceTypeCode: string): void {
  if (
    serviceTypeCode !== ONE_WAY_SERVICE_CODE &&
    serviceTypeCode !== ROUND_TRIP_SERVICE_CODE
  ) {
    throw new BadRequestException('Unsupported service type');
  }
}

// ==================================================
// VALIDATE TRANSFER ROUTE
// ==================================================

export function validateTransferRoute(
  originType: TransferPointType,
  destinationType: TransferPointType,
): void {
  if (
    originType === TransferPointType.AIRPORT &&
    destinationType === TransferPointType.AIRPORT
  ) {
    throw new BadRequestException(
      'Airport-to-airport transfers are not supported',
    );
  }
}

// ==================================================
// RESOLVE TRANSFER SEGMENT
// ==================================================

export function resolveReservationSegment(
  originType: TransferPointType,
  destinationType: TransferPointType,
): ReservationSegment {
  // ==================================================
  // AIRPORT TO HOTEL
  // ==================================================

  if (
    originType === TransferPointType.AIRPORT &&
    destinationType === TransferPointType.HOTEL
  ) {
    return {
      leg: ReservationTransferSegmentLeg.LLEGADA,
      type: ReservationTransferSegmentType.AH,
    };
  }

  // ==================================================
  // HOTEL TO AIRPORT
  // ==================================================

  if (
    originType === TransferPointType.HOTEL &&
    destinationType === TransferPointType.AIRPORT
  ) {
    return {
      leg: ReservationTransferSegmentLeg.SALIDA,
      type: ReservationTransferSegmentType.HA,
    };
  }

  // ==================================================
  // HOTEL TO HOTEL
  // ==================================================

  if (
    originType === TransferPointType.HOTEL &&
    destinationType === TransferPointType.HOTEL
  ) {
    return {
      leg: ReservationTransferSegmentLeg.SALIDA,
      type: ReservationTransferSegmentType.HH,
    };
  }

  // ==================================================
  // UNSUPPORTED ROUTE
  // ==================================================

  validateTransferRoute(originType, destinationType);

  throw new BadRequestException('Unsupported transfer route');
}
