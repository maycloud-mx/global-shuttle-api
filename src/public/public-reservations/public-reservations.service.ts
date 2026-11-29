import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import { randomUUID } from 'node:crypto';

import {
  Prisma,
  TransferPointType,
  ReservationTransferSegmentType,
} from '../../generated/prisma/index.js';

import { PrismaService } from '../../prisma/prisma.service.js';

import { ReservationFolioService } from '../../reservation-common/reservation-folio.service.js';

import {
  ROUND_TRIP_SERVICE_CODE,
  resolveReservationSegment,
  validateReservationServiceType,
  validateTransferRoute,
  type ReservationSegment,
} from '../../reservation-common/reservation-segment.utils.js';

import {
  calculatePickupSchedule,
  toCancunTimestamp,
  toDatabaseDate,
  toDatabaseTime,
  validateReservationSchedule,
  type CalculatedReservationSchedule,
} from '../../reservation-common/reservation-schedule.utils.js';

import {
  calculateVehicleCapacity,
  distributeQuantity,
} from '../../reservation-common/vehicle-capacity.utils.js';

import type {
  CreatePublicReservationDto,
  CreatePublicReservationSegmentDto,
} from '../public-catalogs/dto/public-quote-options.dto.js';

// ==================================================
// CONFIGURATION
// ==================================================

const PENDING_RESERVATION_STATUS_CODE = 'PENDING_PAYMENT';
const PENDING_TRANSFER_STATUS_NAME = 'Pendiente de pago';

const INITIAL_PAYMENT_STATUS = 'PENDING';
const RESERVATION_SOURCE = 'WEB';

const MAX_TRANSACTION_ATTEMPTS = 5;
const MILLISECONDS_PER_MINUTE = 60_000;

// ==================================================
// INTERNAL TYPES
// ==================================================

interface PublicReservationConfiguration {
  userId: number;
  expirationMinutes: number;
}

interface ReservationTransferPoint {
  id: number;
  name: string;
  zoneId: number;
  type: TransferPointType;
}

interface PreparedReservationSegment {
  origin: ReservationTransferPoint;
  destination: ReservationTransferPoint;

  segment: ReservationSegment;
  schedule: CalculatedReservationSchedule;

  flightNumber: string | null;
  airlineId: number | null;
}

// ==================================================
// RESPONSE TYPES
// ==================================================

export interface PublicReservationCurrency {
  id: number;
  name: string;
  code: string;
}

export interface PublicReservationVehicle {
  id: number;
  name: string;
  minPax: number;
  maxPax: number;
}

export interface PublicReservationSegmentResponse {
  origin: {
    id: number;
    name: string;
  };

  destination: {
    id: number;
    name: string;
  };

  segmentType: ReservationSegment['type'];
  segmentLeg: ReservationSegment['leg'];

  serviceDate: string;
  serviceTime: string;

  pickupDate: string;
  pickupTime: string;

  anticipationMinutes: number;
}

export interface PublicReservationTransferGroup {
  uuid: string;

  passengers: number;
  luggage: number;

  price: string;

  outbound: PublicReservationSegmentResponse;
  return: PublicReservationSegmentResponse | null;
}

export interface CreatePublicReservationResponse {
  id: number;
  folio: string;

  reservationStatus: string;
  paymentStatus: string;

  source: string;

  currency: PublicReservationCurrency;

  subtotal: string;
  discount: string;
  total: string;
  paidAmount: string;
  pendingAmount: string;

  serviceType: {
    id: number;
    name: string;
    code: string;
  };

  vehicle: PublicReservationVehicle;

  passengers: number;
  luggage: number;

  unitsRequired: number;
  passengerDistribution: number[];
  luggageDistribution: number[];

  transferCount: number;
  transferGroupCount: number;

  transferGroups: PublicReservationTransferGroup[];

  createdAt: string;
  expiresAt: string;
  serverTime: string;
}

// ==================================================
// SERVICE
// ==================================================

@Injectable()
export class PublicReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservationFolioService: ReservationFolioService,
  ) {}

  // ==================================================
  // CREATE PUBLIC RESERVATION
  // ==================================================

  async create(
    dto: CreatePublicReservationDto,
  ): Promise<CreatePublicReservationResponse> {
    const configuration = this.getConfiguration();

    // ==================================================
    // VALIDATE DIFFERENT TRANSFER POINTS
    // ==================================================

    if (dto.originTransferPointId === dto.destinationTransferPointId) {
      throw new BadRequestException(
        'Origin and destination transfer points must be different',
      );
    }

    // ==================================================
    // NORMALIZE CUSTOMER INFORMATION
    // ==================================================

    const firstName = dto.customer.firstName.trim();
    const lastName = dto.customer.lastName.trim();

    const email = dto.customer.email.trim().toLowerCase();

    const phone = dto.customer.phone.trim();

    if (!firstName || !lastName || !email || !phone) {
      throw new BadRequestException('Customer information is incomplete');
    }

    // ==================================================
    // NORMALIZE LUGGAGE
    // ==================================================

    const luggage = dto.luggage ?? 0;

    // ==================================================
    // CREATE RESERVATION WITH TRANSACTION RETRIES
    // ==================================================

    for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt++) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            // ==================================================
            // LOAD REQUIRED CATALOGS
            // ==================================================

            const [
              serviceType,
              origin,
              destination,
              country,
              reservationStatus,
              transferStatus,
              systemUser,
            ] = await Promise.all([
              tx.serviceType.findFirst({
                where: {
                  id: dto.serviceTypeId,
                  status: true,
                },

                select: {
                  id: true,
                  name: true,
                  code: true,
                },
              }),

              tx.transferPoint.findFirst({
                where: {
                  id: dto.originTransferPointId,
                  status: true,

                  zone: {
                    status: true,
                  },
                },

                select: {
                  id: true,
                  name: true,
                  zoneId: true,
                  type: true,
                },
              }),

              tx.transferPoint.findFirst({
                where: {
                  id: dto.destinationTransferPointId,
                  status: true,

                  zone: {
                    status: true,
                  },
                },

                select: {
                  id: true,
                  name: true,
                  zoneId: true,
                  type: true,
                },
              }),

              tx.country.findFirst({
                where: {
                  id: dto.customer.countryId,
                  status: true,
                },

                select: {
                  id: true,
                },
              }),

              tx.reservationStatus.findFirst({
                where: {
                  code: PENDING_RESERVATION_STATUS_CODE,
                  status: true,
                },

                select: {
                  id: true,
                  code: true,
                },
              }),

              tx.transferStatus.findFirst({
                where: {
                  name: PENDING_TRANSFER_STATUS_NAME,
                  status: true,
                },

                select: {
                  id: true,
                },
              }),

              tx.user.findUnique({
                where: {
                  id: configuration.userId,
                },

                select: {
                  id: true,
                },
              }),
            ]);

            // ==================================================
            // VALIDATE REQUIRED CATALOGS
            // ==================================================

            if (!serviceType) {
              throw new NotFoundException('Active service type not found');
            }

            if (!origin) {
              throw new NotFoundException(
                'Active origin transfer point not found',
              );
            }

            if (!destination) {
              throw new NotFoundException(
                'Active destination transfer point not found',
              );
            }

            if (!country) {
              throw new NotFoundException('Active customer country not found');
            }

            if (!reservationStatus) {
              throw new InternalServerErrorException(
                'Public reservation status is not configured',
              );
            }

            if (!transferStatus) {
              throw new InternalServerErrorException(
                'Public transfer status is not configured',
              );
            }

            if (!systemUser) {
              throw new InternalServerErrorException(
                'Public reservation user is not configured',
              );
            }

            // ==================================================
            // VALIDATE SERVICE TYPE AND ROUTE
            // ==================================================

            validateReservationServiceType(serviceType.code);

            validateTransferRoute(origin.type, destination.type);

            const isRoundTrip = serviceType.code === ROUND_TRIP_SERVICE_CODE;

            // ==================================================
            // VALIDATE RETURN INFORMATION
            // ==================================================

            if (isRoundTrip && !dto.return) {
              throw new BadRequestException(
                'Return information is required for a round-trip service',
              );
            }

            if (!isRoundTrip && dto.return != null) {
              throw new BadRequestException(
                'Return information is not allowed for a one-way service',
              );
            }

            // ==================================================
            // VALIDATE SELECTED RATE
            // ==================================================

            const rate = await tx.rate.findFirst({
              where: {
                id: dto.rateId,

                originZoneId: origin.zoneId,
                destinationZoneId: destination.zoneId,

                serviceTypeId: serviceType.id,

                status: true,

                price: {
                  gt: 0,
                },

                currency: {
                  status: true,
                },

                vehicle: {
                  status: true,
                },
              },

              select: {
                id: true,
                price: true,

                currency: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                  },
                },

                vehicle: {
                  select: {
                    id: true,
                    name: true,
                    minPax: true,
                    maxPax: true,
                  },
                },
              },
            });

            if (!rate) {
              throw new BadRequestException(
                'The selected rate is no longer available',
              );
            }

            // ==================================================
            // CALCULATE VEHICLE CAPACITY
            // ==================================================

            const capacity = calculateVehicleCapacity(
              dto.passengers,
              rate.vehicle.minPax,
              rate.vehicle.maxPax,
            );

            if (!capacity) {
              throw new BadRequestException(
                'The selected vehicle is not compatible with the number of passengers',
              );
            }

            // ==================================================
            // DISTRIBUTE LUGGAGE
            // ==================================================

            const luggageDistribution = distributeQuantity(
              luggage,
              capacity.unitsRequired,
            );

            // ==================================================
            // CALCULATE RESERVATION AMOUNTS
            // ==================================================

            const subtotal = rate.price.mul(capacity.unitsRequired);

            const discount = new Prisma.Decimal(0);

            const total = subtotal.minus(discount);

            const paidAmount = new Prisma.Decimal(0);

            const pendingAmount = total.minus(paidAmount);

            // Validate the maximum amount supported by DECIMAL(12,2).

            if (total.gt(new Prisma.Decimal('9999999999.99'))) {
              throw new BadRequestException(
                'Reservation total exceeds the supported amount',
              );
            }

            // ==================================================
            // VALIDATE EXPECTED PRICE
            // ==================================================

            const expectedTotal = new Prisma.Decimal(dto.expectedTotal);

            if (!total.equals(expectedTotal)) {
              throw new ConflictException({
                message:
                  'The selected rate has changed. Please review the updated price',

                code: 'RATE_PRICE_CHANGED',

                expectedTotal: expectedTotal.toFixed(2),
                currentTotal: total.toFixed(2),

                currencyCode: rate.currency.code,
              });
            }

            // ==================================================
            // PREPARE OUTBOUND SEGMENT
            // ==================================================

            const outbound = await this.prepareSegment(
              tx,
              origin,
              destination,
              dto.outbound,
            );

            // ==================================================
            // PREPARE RETURN SEGMENT
            // ==================================================

            const returnSegment =
              isRoundTrip && dto.return
                ? await this.prepareSegment(tx, destination, origin, dto.return)
                : null;

            // ==================================================
            // VALIDATE RESERVATION SCHEDULE
            // ==================================================

            validateReservationSchedule(
              outbound.schedule,
              returnSegment?.schedule,
            );

            // ==================================================
            // GENERATE RESERVATION FOLIO
            // ==================================================

            const folio =
              await this.reservationFolioService.generateNextFolio(tx);

            // ==================================================
            // RESOLVE RESERVATION EXPIRATION
            // ==================================================

            const now = new Date();

            const expiresAt = new Date(
              now.getTime() +
                configuration.expirationMinutes * MILLISECONDS_PER_MINUTE,
            );

            // Ensure that the payment window ends before pickup.

            this.validatePaymentWindow(outbound.schedule, expiresAt);

            if (returnSegment) {
              this.validatePaymentWindow(returnSegment.schedule, expiresAt);
            }

            // ==================================================
            // CREATE RESERVATION AND CUSTOMER
            // ==================================================

            const reservation = await tx.reservation.create({
              data: {
                folio,

                currency: {
                  connect: {
                    id: rate.currency.id,
                  },
                },

                subtotal,
                discount,
                total,
                paidAmount,
                pendingAmount,

                reservationStatus: {
                  connect: {
                    id: reservationStatus.id,
                  },
                },

                paymentStatus: INITIAL_PAYMENT_STATUS,

                source: RESERVATION_SOURCE,

                expiresAt,

                createdBy: {
                  connect: {
                    id: systemUser.id,
                  },
                },

                reservationCustomer: {
                  create: {
                    firstName,
                    lastName,
                    email,
                    phone,

                    country: {
                      connect: {
                        id: country.id,
                      },
                    },
                  },
                },
              },

              select: {
                id: true,
                folio: true,
                createdAt: true,
                source: true,
                paymentStatus: true,
              },
            });

            // ==================================================
            // CREATE TRANSFERS PER CONTRACTED UNIT
            // ==================================================

            const transferGroups: PublicReservationTransferGroup[] = [];

            for (let index = 0; index < capacity.unitsRequired; index++) {
              const transferGroupUuid = randomUUID();

              const unitPassengers = capacity.passengerDistribution[index];

              const unitLuggage = luggageDistribution[index];

              // ==================================================
              // CREATE OUTBOUND TRANSFER
              // ==================================================

              await tx.reservationTransfer.create({
                data: {
                  reservationId: reservation.id,

                  serviceTypeId: serviceType.id,

                  vehicleId: rate.vehicle.id,

                  rateId: rate.id,

                  price: rate.price,

                  originTransferPointId: outbound.origin.id,

                  destinationTransferPointId: outbound.destination.id,

                  segmentLeg: outbound.segment.leg,

                  segmentType: outbound.segment.type,

                  transferGroupUuid,

                  serviceDate: toDatabaseDate(outbound.schedule.serviceDate),

                  serviceTime: toDatabaseTime(outbound.schedule.serviceTime),

                  pickupDate: toDatabaseDate(outbound.schedule.pickupDate),

                  pickupTime: toDatabaseTime(outbound.schedule.pickupTime),

                  passengers: unitPassengers,
                  luggage: unitLuggage,

                  flightNumber: outbound.flightNumber,

                  airlineId: outbound.airlineId,

                  transferStatusId: transferStatus.id,
                },
              });

              // ==================================================
              // CREATE RETURN TRANSFER
              // ==================================================

              if (returnSegment) {
                await tx.reservationTransfer.create({
                  data: {
                    reservationId: reservation.id,

                    serviceTypeId: serviceType.id,

                    vehicleId: rate.vehicle.id,

                    rateId: rate.id,

                    // The complete round-trip price
                    // is stored on outbound.

                    price: new Prisma.Decimal(0),

                    originTransferPointId: returnSegment.origin.id,

                    destinationTransferPointId: returnSegment.destination.id,

                    segmentLeg: returnSegment.segment.leg,

                    segmentType: returnSegment.segment.type,

                    transferGroupUuid,

                    serviceDate: toDatabaseDate(
                      returnSegment.schedule.serviceDate,
                    ),

                    serviceTime: toDatabaseTime(
                      returnSegment.schedule.serviceTime,
                    ),

                    pickupDate: toDatabaseDate(
                      returnSegment.schedule.pickupDate,
                    ),

                    pickupTime: toDatabaseTime(
                      returnSegment.schedule.pickupTime,
                    ),

                    passengers: unitPassengers,
                    luggage: unitLuggage,

                    flightNumber: returnSegment.flightNumber,

                    airlineId: returnSegment.airlineId,

                    transferStatusId: transferStatus.id,
                  },
                });
              }

              // ==================================================
              // BUILD TRANSFER GROUP RESPONSE
              // ==================================================

              transferGroups.push({
                uuid: transferGroupUuid,

                passengers: unitPassengers,
                luggage: unitLuggage,

                price: rate.price.toFixed(2),

                outbound: this.mapSegmentResponse(outbound),

                return: returnSegment
                  ? this.mapSegmentResponse(returnSegment)
                  : null,
              });
            }

            // ==================================================
            // RESPONSE
            // ==================================================

            return {
              id: reservation.id,
              folio: reservation.folio,

              reservationStatus: reservationStatus.code,

              paymentStatus: reservation.paymentStatus,

              source: reservation.source,

              currency: rate.currency,

              subtotal: subtotal.toFixed(2),
              discount: discount.toFixed(2),
              total: total.toFixed(2),
              paidAmount: paidAmount.toFixed(2),
              pendingAmount: pendingAmount.toFixed(2),

              serviceType,

              vehicle: rate.vehicle,

              passengers: dto.passengers,
              luggage,

              unitsRequired: capacity.unitsRequired,

              passengerDistribution: capacity.passengerDistribution,

              luggageDistribution,

              transferCount: capacity.unitsRequired * (isRoundTrip ? 2 : 1),

              transferGroupCount: transferGroups.length,

              transferGroups,

              createdAt: reservation.createdAt.toISOString(),

              expiresAt: expiresAt.toISOString(),
            };
          },

          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          },
        );

        // Return the server time after the transaction commits.

        return {
          ...result,

          serverTime: new Date().toISOString(),
        };
      } catch (error) {
        // ==================================================
        // RETRY TRANSACTION CONFLICTS
        // ==================================================

        const isRetryable =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' || error.code === 'P2002');

        if (!isRetryable) {
          throw error;
        }

        if (attempt === MAX_TRANSACTION_ATTEMPTS) {
          throw new ConflictException(
            'Unable to create the reservation. Please try again',
          );
        }
      }
    }

    throw new ConflictException('Unable to create the reservation');
  }

  // ==================================================
  // PREPARE RESERVATION SEGMENT
  // ==================================================

  private async prepareSegment(
    tx: Prisma.TransactionClient,

    origin: ReservationTransferPoint,

    destination: ReservationTransferPoint,

    dto: CreatePublicReservationSegmentDto,
  ): Promise<PreparedReservationSegment> {
    // ==================================================
    // RESOLVE SEGMENT TYPE AND LEG
    // ==================================================

    const segment = resolveReservationSegment(origin.type, destination.type);

    // ==================================================
    // VALIDATE FLIGHT INFORMATION
    // ==================================================

    const flightNumber = dto.flightNumber?.trim().toUpperCase() || null;

    const airlineId = dto.airlineId ?? null;

    const requiresFlightInformation =
      segment.type === ReservationTransferSegmentType.AH ||
      segment.type === ReservationTransferSegmentType.HA;

    if (requiresFlightInformation) {
      if (!flightNumber || !airlineId) {
        throw new BadRequestException(
          'Flight number and airline are required for airport transfers',
        );
      }

      const airline = await tx.airline.findFirst({
        where: {
          id: airlineId,
          status: true,
        },

        select: {
          id: true,
        },
      });

      if (!airline) {
        throw new NotFoundException('Active airline not found');
      }
    } else {
      if (flightNumber || airlineId !== null) {
        throw new BadRequestException(
          'Flight information is not allowed for hotel-to-hotel transfers',
        );
      }
    }

    // ==================================================
    // FIND CONFIGURED PICKUP ANTICIPATION
    // ==================================================

    const configuredTime =
      segment.type === ReservationTransferSegmentType.HA
        ? await tx.zoneTransferPointTime.findUnique({
            where: {
              zoneId_transferPointId: {
                zoneId: origin.zoneId,
                transferPointId: destination.id,
              },
            },

            select: {
              hours: true,
            },
          })
        : null;

    // ==================================================
    // CALCULATE PICKUP SCHEDULE
    // ==================================================

    const schedule = calculatePickupSchedule(
      {
        serviceDate: dto.serviceDate,
        serviceTime: dto.serviceTime,
      },

      segment.type,

      configuredTime?.hours,
    );

    // ==================================================
    // RESPONSE
    // ==================================================

    return {
      origin,
      destination,

      segment,
      schedule,

      flightNumber,
      airlineId,
    };
  }

  // ==================================================
  // VALIDATE PAYMENT WINDOW
  // ==================================================

  private validatePaymentWindow(
    schedule: CalculatedReservationSchedule,
    expiresAt: Date,
  ): void {
    const pickupAt = toCancunTimestamp(
      schedule.pickupDate,
      schedule.pickupTime,
    );

    if (pickupAt <= expiresAt.getTime()) {
      throw new BadRequestException(
        'The pickup date/time must be later than the reservation payment deadline',
      );
    }
  }

  // ==================================================
  // MAP SEGMENT RESPONSE
  // ==================================================

  private mapSegmentResponse(
    prepared: PreparedReservationSegment,
  ): PublicReservationSegmentResponse {
    return {
      origin: {
        id: prepared.origin.id,
        name: prepared.origin.name,
      },

      destination: {
        id: prepared.destination.id,
        name: prepared.destination.name,
      },

      segmentType: prepared.segment.type,
      segmentLeg: prepared.segment.leg,

      serviceDate: prepared.schedule.serviceDate,

      serviceTime: prepared.schedule.serviceTime,

      pickupDate: prepared.schedule.pickupDate,

      pickupTime: prepared.schedule.pickupTime,

      anticipationMinutes: prepared.schedule.anticipationMinutes,
    };
  }

  // ==================================================
  // GET PUBLIC RESERVATION CONFIGURATION
  // ==================================================

  private getConfiguration(): PublicReservationConfiguration {
    const userId = Number(process.env.PUBLIC_RESERVATION_USER_ID);

    const expirationMinutes = Number(
      process.env.PUBLIC_RESERVATION_EXPIRATION_MINUTES ?? 30,
    );

    if (!Number.isSafeInteger(userId) || userId < 1) {
      throw new InternalServerErrorException(
        'Invalid public reservation user configuration',
      );
    }

    if (!Number.isSafeInteger(expirationMinutes) || expirationMinutes < 1) {
      throw new InternalServerErrorException(
        'Invalid public reservation expiration configuration',
      );
    }

    return {
      userId,
      expirationMinutes,
    };
  }
}
