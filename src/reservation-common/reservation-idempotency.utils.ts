import { BadRequestException } from '@nestjs/common';

import { createHash } from 'node:crypto';

import type {
  CreatePublicReservationDto,
  CreatePublicReservationSegmentDto,
} from '../public/public-catalogs/dto/public-quote-options.dto.js';

// ==================================================
// IDEMPOTENCY CONFIGURATION
// ==================================================

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// ==================================================
// TYPES
// ==================================================

interface NormalizedReservationCustomer {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  countryId: number;
}

interface NormalizedReservationSegment {
  serviceDate: string;
  serviceTime: string;
  flightNumber: string | null;
  airlineId: number | null;
}

interface NormalizedPublicReservationRequest {
  serviceTypeId: number;
  rateId: number;

  originTransferPointId: number;
  destinationTransferPointId: number;

  passengers: number;
  luggage: number;

  expectedTotal: string;

  customer: NormalizedReservationCustomer;

  outbound: NormalizedReservationSegment;
  return: NormalizedReservationSegment | null;
}

// ==================================================
// VALIDATE IDEMPOTENCY KEY
// ==================================================

export function validateIdempotencyKey(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestException('Idempotency-Key header is required');
  }

  const normalizedKey = value.trim().toLowerCase();

  if (!UUID_V4_REGEX.test(normalizedKey)) {
    throw new BadRequestException('Idempotency-Key must be a valid UUID v4');
  }

  return normalizedKey;
}

// ==================================================
// NORMALIZE RESERVATION SEGMENT
// ==================================================

function normalizeReservationSegment(
  segment: CreatePublicReservationSegmentDto,
): NormalizedReservationSegment {
  return {
    serviceDate: segment.serviceDate,

    serviceTime: segment.serviceTime,

    flightNumber: segment.flightNumber?.trim().toUpperCase() || null,

    airlineId: segment.airlineId ?? null,
  };
}

// ==================================================
// NORMALIZE PUBLIC RESERVATION REQUEST
// ==================================================

export function normalizePublicReservationRequest(
  dto: CreatePublicReservationDto,
): NormalizedPublicReservationRequest {
  return {
    serviceTypeId: dto.serviceTypeId,

    rateId: dto.rateId,

    originTransferPointId: dto.originTransferPointId,

    destinationTransferPointId: dto.destinationTransferPointId,

    passengers: dto.passengers,

    luggage: dto.luggage ?? 0,

    expectedTotal: dto.expectedTotal,

    customer: {
      firstName: dto.customer.firstName.trim(),

      lastName: dto.customer.lastName.trim(),

      email: dto.customer.email.trim().toLowerCase(),

      phone: dto.customer.phone.trim(),

      countryId: dto.customer.countryId,
    },

    outbound: normalizeReservationSegment(dto.outbound),

    return: dto.return ? normalizeReservationSegment(dto.return) : null,
  };
}

// ==================================================
// GENERATE RESERVATION REQUEST HASH
// ==================================================

export function generateReservationRequestHash(
  dto: CreatePublicReservationDto,
): string {
  const normalizedRequest = normalizePublicReservationRequest(dto);

  const serializedRequest = JSON.stringify(normalizedRequest);

  return createHash('sha256').update(serializedRequest, 'utf8').digest('hex');
}
