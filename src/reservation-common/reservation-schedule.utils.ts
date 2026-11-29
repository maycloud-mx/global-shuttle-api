import { BadRequestException } from '@nestjs/common';

import {
  Prisma,
  ReservationTransferSegmentType,
} from '../generated/prisma/index.js';

// ==================================================
// SCHEDULE CONFIGURATION
// ==================================================

export const CANCUN_TIME_ZONE = 'America/Cancun';
export const CANCUN_UTC_OFFSET = '-05:00';

export const DEFAULT_PICKUP_ANTICIPATION_MINUTES = 90;

const MILLISECONDS_PER_MINUTE = 60_000;

// ==================================================
// TYPES
// ==================================================

export interface ReservationServiceSchedule {
  serviceDate: string;
  serviceTime: string;
}

export interface ReservationTransferSchedule extends ReservationServiceSchedule {
  pickupDate: string;
  pickupTime: string;
}

export interface CalculatedReservationSchedule extends ReservationTransferSchedule {
  anticipationMinutes: number;
}

// ==================================================
// VALIDATE CALENDAR DATE
// ==================================================

export function validateCalendarDate(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException('Invalid calendar date format');
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException('Invalid calendar date');
  }
}

// ==================================================
// VALIDATE CLOCK TIME
// ==================================================

export function validateClockTime(value: string): void {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new BadRequestException('Invalid time format. Expected HH:mm');
  }
}

// ==================================================
// DATABASE DATE CONVERSION
// ==================================================

export function toDatabaseDate(value: string): Date {
  validateCalendarDate(value);

  return new Date(`${value}T00:00:00.000Z`);
}

// ==================================================
// DATABASE TIME CONVERSION
// ==================================================

export function toDatabaseTime(value: string): Date {
  validateClockTime(value);

  return new Date(`1970-01-01T${value}:00.000Z`);
}

// ==================================================
// FORMAT DATABASE DATE
// ==================================================

export function formatDatabaseDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

// ==================================================
// FORMAT DATABASE TIME
// ==================================================

export function formatDatabaseTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}

// ==================================================
// CONVERT CANCUN LOCAL DATE/TIME TO TIMESTAMP
// ==================================================

export function toCancunTimestamp(date: string, time: string): number {
  validateCalendarDate(date);
  validateClockTime(time);

  const timestamp = Date.parse(`${date}T${time}:00${CANCUN_UTC_OFFSET}`);

  if (Number.isNaN(timestamp)) {
    throw new BadRequestException('Invalid service or pickup date/time');
  }

  return timestamp;
}

// ==================================================
// FORMAT TIMESTAMP AS CANCUN LOCAL DATE/TIME
// ==================================================

export function formatCancunDateTime(timestamp: number): {
  date: string;
  time: string;
} {
  const value = new Date(timestamp);

  if (Number.isNaN(value.getTime())) {
    throw new BadRequestException('Invalid timestamp');
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CANCUN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);

  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const date = [getPart('year'), getPart('month'), getPart('day')].join('-');

  const time = [getPart('hour'), getPart('minute')].join(':');

  return {
    date,
    time,
  };
}

// ==================================================
// CONVERT CONFIGURED HOURS TO MINUTES
// ==================================================

export function convertAnticipationToMinutes(value: Prisma.Decimal): number {
  // Values represent hours and minutes, not decimal hours.
  //
  // 4.30 = 4 hours and 30 minutes.
  // 4.10 = 4 hours and 10 minutes.

  const [hours, minutes] = value.toFixed(2).split('.').map(Number);

  if (
    value.isNegative() ||
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new BadRequestException('Invalid pickup anticipation configuration');
  }

  return hours * 60 + minutes;
}

// ==================================================
// RESOLVE PICKUP ANTICIPATION
// ==================================================

export function resolvePickupAnticipationMinutes(
  configuredHours?: Prisma.Decimal | null,
): number {
  if (configuredHours == null) {
    return DEFAULT_PICKUP_ANTICIPATION_MINUTES;
  }

  return convertAnticipationToMinutes(configuredHours);
}

// ==================================================
// CALCULATE AUTOMATIC PICKUP SCHEDULE
// ==================================================

export function calculatePickupSchedule(
  schedule: ReservationServiceSchedule,
  segmentType: ReservationTransferSegmentType,
  configuredHours?: Prisma.Decimal | null,
): CalculatedReservationSchedule {
  const { serviceDate, serviceTime } = schedule;

  const serviceAt = toCancunTimestamp(serviceDate, serviceTime);

  // ==================================================
  // AIRPORT TO HOTEL / HOTEL TO HOTEL
  // ==================================================

  if (
    segmentType === ReservationTransferSegmentType.AH ||
    segmentType === ReservationTransferSegmentType.HH
  ) {
    return {
      serviceDate,
      serviceTime,

      pickupDate: serviceDate,
      pickupTime: serviceTime,

      anticipationMinutes: 0,
    };
  }

  // ==================================================
  // HOTEL TO AIRPORT
  // ==================================================

  if (segmentType === ReservationTransferSegmentType.HA) {
    const anticipationMinutes =
      resolvePickupAnticipationMinutes(configuredHours);

    const pickupAt = serviceAt - anticipationMinutes * MILLISECONDS_PER_MINUTE;

    const pickup = formatCancunDateTime(pickupAt);

    return {
      serviceDate,
      serviceTime,

      pickupDate: pickup.date,
      pickupTime: pickup.time,

      anticipationMinutes,
    };
  }

  throw new BadRequestException('Unsupported transfer segment type');
}

// ==================================================
// VALIDATE FUTURE TRANSFER SCHEDULE
// ==================================================

export function validateFutureTransferSchedule(
  schedule: ReservationTransferSchedule,
  now: number = Date.now(),
): void {
  const serviceAt = toCancunTimestamp(
    schedule.serviceDate,
    schedule.serviceTime,
  );

  const pickupAt = toCancunTimestamp(schedule.pickupDate, schedule.pickupTime);

  if (serviceAt < now || pickupAt < now) {
    throw new BadRequestException(
      'Service and pickup date/time cannot be in the past',
    );
  }
}

// ==================================================
// VALIDATE ROUND TRIP CHRONOLOGY
// ==================================================

export function validateRoundTripChronology(
  outbound: ReservationTransferSchedule,
  returnSchedule: ReservationTransferSchedule,
): void {
  const outboundServiceAt = toCancunTimestamp(
    outbound.serviceDate,
    outbound.serviceTime,
  );

  const outboundPickupAt = toCancunTimestamp(
    outbound.pickupDate,
    outbound.pickupTime,
  );

  const returnServiceAt = toCancunTimestamp(
    returnSchedule.serviceDate,
    returnSchedule.serviceTime,
  );

  const returnPickupAt = toCancunTimestamp(
    returnSchedule.pickupDate,
    returnSchedule.pickupTime,
  );

  if (
    returnServiceAt <= outboundServiceAt ||
    returnPickupAt <= outboundPickupAt
  ) {
    throw new BadRequestException(
      'Return date/time must be later than outbound date/time',
    );
  }
}

// ==================================================
// VALIDATE RESERVATION SCHEDULE
// ==================================================

export function validateReservationSchedule(
  outbound: ReservationTransferSchedule,
  returnSchedule?: ReservationTransferSchedule | null,
  now: number = Date.now(),
): void {
  // Validate outbound schedule.

  validateFutureTransferSchedule(outbound, now);

  if (!returnSchedule) {
    return;
  }

  // Validate return schedule.

  validateFutureTransferSchedule(returnSchedule, now);

  // Validate chronological order.

  validateRoundTripChronology(outbound, returnSchedule);
}
