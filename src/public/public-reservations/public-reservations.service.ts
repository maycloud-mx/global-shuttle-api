import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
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
  formatDatabaseDate,
  formatDatabaseTime,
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

import {
  validateIdempotencyKey,
  generateReservationRequestHash,
} from '../../reservation-common/reservation-idempotency.utils.js';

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
const TRANSACTION_MAX_WAIT_MS = 5_000;
const TRANSACTION_TIMEOUT_MS = 20_000;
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
    rawIdempotencyKey: string | undefined,
  ): Promise<CreatePublicReservationResponse> {
    const idempotencyKey = validateIdempotencyKey(rawIdempotencyKey);
    const requestHash = generateReservationRequestHash(dto);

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
        // Fast path: a committed reservation does not need a write transaction.
        // Keep the second lookup inside the transaction to protect new requests.
        const existing = await this.findIdempotentReservation(
          this.prisma,
          idempotencyKey,
          requestHash,
        );

        if (existing) {
          return { ...existing, serverTime: new Date().toISOString() };
        }

        const result = await this.prisma.$transaction(
          async (tx) => {
            // Check the original operation before validating mutable catalogs.
            const existing = await this.findIdempotentReservation(
              tx,
              idempotencyKey,
              requestHash,
            );

            if (existing) {
              return existing;
            }

            const configuration = this.getConfiguration();

            // ==================================================
            // LOAD REQUIRED CATALOGS
            // ==================================================

            const [
              serviceType,
              transferPoints,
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

              tx.transferPoint.findMany({
                where: {
                  id: {
                    in: [
                      dto.originTransferPointId,
                      dto.destinationTransferPointId,
                    ],
                  },
                  status: true,
                  zone: { status: true },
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

            const origin = transferPoints.find(
              (point) => point.id === dto.originTransferPointId,
            );
            const destination = transferPoints.find(
              (point) => point.id === dto.destinationTransferPointId,
            );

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
                  requiresQuote: false,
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

            const validatedAirlineIds = new Set<number>();

            const outbound = await this.prepareSegment(
              tx,
              origin,
              destination,
              dto.outbound,
              validatedAirlineIds,
            );

            // ==================================================
            // PREPARE RETURN SEGMENT
            // ==================================================

            const returnSegment =
              isRoundTrip && dto.return
                ? await this.prepareSegment(
                    tx,
                    destination,
                    origin,
                    dto.return,
                    validatedAirlineIds,
                  )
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
                idempotencyKey,
                requestHash,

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
            const transfers: Prisma.ReservationTransferCreateManyInput[] = [];

            const buildTransfer = (
              prepared: PreparedReservationSegment,
              transferGroupUuid: string,
              passengers: number,
              luggage: number,
              price: Prisma.Decimal,
            ): Prisma.ReservationTransferCreateManyInput => ({
              reservationId: reservation.id,
              serviceTypeId: serviceType.id,
              vehicleId: rate.vehicle.id,
              rateId: rate.id,
              price,
              originTransferPointId: prepared.origin.id,
              destinationTransferPointId: prepared.destination.id,
              segmentLeg: prepared.segment.leg,
              segmentType: prepared.segment.type,
              transferGroupUuid,
              serviceDate: toDatabaseDate(prepared.schedule.serviceDate),
              serviceTime: toDatabaseTime(prepared.schedule.serviceTime),
              pickupDate: toDatabaseDate(prepared.schedule.pickupDate),
              pickupTime: toDatabaseTime(prepared.schedule.pickupTime),
              passengers,
              luggage,
              flightNumber: prepared.flightNumber,
              airlineId: prepared.airlineId,
              transferStatusId: transferStatus.id,
            });

            for (let index = 0; index < capacity.unitsRequired; index++) {
              const transferGroupUuid = randomUUID();
              const unitPassengers = capacity.passengerDistribution[index];
              const unitLuggage = luggageDistribution[index];

              transfers.push(
                buildTransfer(
                  outbound,
                  transferGroupUuid,
                  unitPassengers,
                  unitLuggage,
                  rate.price,
                ),
              );

              if (returnSegment) {
                // The full round-trip price remains on the outbound transfer.
                transfers.push(
                  buildTransfer(
                    returnSegment,
                    transferGroupUuid,
                    unitPassengers,
                    unitLuggage,
                    new Prisma.Decimal(0),
                  ),
                );
              }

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

            // Insert all transfers atomically; never skip duplicate rows.
            const inserted = await tx.reservationTransfer.createMany({
              data: transfers,
            });

            if (inserted.count !== transfers.length) {
              throw new InternalServerErrorException(
                'Unable to create all reservation transfers',
              );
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
            maxWait: TRANSACTION_MAX_WAIT_MS,
            timeout: TRANSACTION_TIMEOUT_MS,
          },
        );

        // Return the server time after the transaction commits.

        return {
          ...result,

          serverTime: new Date().toISOString(),
        };
      } catch (error) {
        if (!this.isRetryableTransactionError(error)) {
          throw error;
        }

        // The transaction has ended. A competing request (or an ambiguous
        // commit after a disconnect) may already have persisted the key.
        try {
          const existing = await this.findIdempotentReservation(
            this.prisma,
            idempotencyKey,
            requestHash,
          );

          if (existing) {
            return { ...existing, serverTime: new Date().toISOString() };
          }
        } catch (recoveryError) {
          if (!this.isRetryableTransactionError(recoveryError)) {
            throw recoveryError;
          }
        }

        if (attempt === MAX_TRANSACTION_ATTEMPTS) {
          throw new ServiceUnavailableException(
            'Unable to complete the reservation. Please retry using the same Idempotency-Key',
          );
        }

        // Bounded exponential backoff with jitter to reduce contention.
        const delayMs =
          100 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100);
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw new ServiceUnavailableException('Unable to complete the reservation');
  }

  private isRetryableTransactionError(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return [
        'P1001',
        'P1002',
        'P1017',
        'P2002',
        'P2024',
        'P2028',
        'P2034',
      ].includes(error.code);
    }

    return (
      error instanceof Prisma.PrismaClientUnknownRequestError &&
      /MysqlError\s*\{\s*code:\s*1020\b/.test(error.message)
    );
  }

  // ==================================================
  // RECOVER EXISTING IDEMPOTENT RESERVATION
  // ==================================================

  private async findIdempotentReservation(
    tx: Prisma.TransactionClient,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<Omit<CreatePublicReservationResponse, 'serverTime'> | null> {
    const reservation = await tx.reservation.findUnique({
      where: { idempotencyKey },
      select: {
        id: true,
        folio: true,
        source: true,
        requestHash: true,
        paymentStatus: true,
        subtotal: true,
        discount: true,
        total: true,
        paidAmount: true,
        pendingAmount: true,
        createdAt: true,
        expiresAt: true,
        reservationStatus: { select: { code: true } },
        currency: { select: { id: true, name: true, code: true } },
        transfers: {
          orderBy: { id: 'asc' },
          include: {
            serviceType: { select: { id: true, name: true, code: true } },
            vehicle: {
              select: { id: true, name: true, minPax: true, maxPax: true },
            },
            originTransferPoint: { select: { id: true, name: true } },
            destinationTransferPoint: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!reservation) {
      return null;
    }

    if (
      reservation.source !== RESERVATION_SOURCE ||
      reservation.requestHash !== requestHash
    ) {
      throw new ConflictException({
        message:
          'Idempotency-Key has already been used with different reservation data',
        code: 'IDEMPOTENCY_KEY_CONFLICT',
      });
    }

    const first = reservation.transfers[0];

    if (!first || !reservation.expiresAt) {
      throw new InternalServerErrorException(
        'Stored public reservation is incomplete',
      );
    }

    const isRoundTrip = first.serviceType.code === ROUND_TRIP_SERVICE_CODE;
    const groups = new Map<string, typeof reservation.transfers>();

    for (const transfer of reservation.transfers) {
      const group = groups.get(transfer.transferGroupUuid) ?? [];
      group.push(transfer);
      groups.set(transfer.transferGroupUuid, group);
    }

    const mapSegment = (
      transfer: (typeof reservation.transfers)[number],
    ): PublicReservationSegmentResponse => {
      const serviceDate = formatDatabaseDate(transfer.serviceDate);
      const serviceTime = formatDatabaseTime(transfer.serviceTime);
      const pickupDate = formatDatabaseDate(transfer.pickupDate);
      const pickupTime = formatDatabaseTime(transfer.pickupTime);

      return {
        origin: transfer.originTransferPoint,
        destination: transfer.destinationTransferPoint,
        segmentType: transfer.segmentType,
        segmentLeg: transfer.segmentLeg,
        serviceDate,
        serviceTime,
        pickupDate,
        pickupTime,
        anticipationMinutes:
          (toCancunTimestamp(serviceDate, serviceTime) -
            toCancunTimestamp(pickupDate, pickupTime)) /
          MILLISECONDS_PER_MINUTE,
      };
    };

    const transferGroups: PublicReservationTransferGroup[] = [];

    for (const [uuid, group] of groups) {
      const outbound = group[0];
      const inbound = group[1];

      if (!outbound || group.length !== (isRoundTrip ? 2 : 1)) {
        throw new InternalServerErrorException(
          'Invalid stored public transfer group',
        );
      }

      transferGroups.push({
        uuid,
        passengers: outbound.passengers,
        luggage: outbound.luggage,
        price: group
          .reduce(
            (sum, transfer) => sum.plus(transfer.price),
            new Prisma.Decimal(0),
          )
          .toFixed(2),
        outbound: mapSegment(outbound),
        return: inbound ? mapSegment(inbound) : null,
      });
    }

    const passengerDistribution = transferGroups.map(
      (group) => group.passengers,
    );
    const luggageDistribution = transferGroups.map((group) => group.luggage);

    return {
      id: reservation.id,
      folio: reservation.folio,
      reservationStatus: reservation.reservationStatus.code,
      paymentStatus: reservation.paymentStatus,
      source: reservation.source,
      currency: reservation.currency,
      subtotal: reservation.subtotal.toFixed(2),
      discount: reservation.discount.toFixed(2),
      total: reservation.total.toFixed(2),
      paidAmount: reservation.paidAmount.toFixed(2),
      pendingAmount: reservation.pendingAmount.toFixed(2),
      serviceType: first.serviceType,
      vehicle: first.vehicle,
      passengers: passengerDistribution.reduce((sum, value) => sum + value, 0),
      luggage: luggageDistribution.reduce((sum, value) => sum + value, 0),
      unitsRequired: transferGroups.length,
      passengerDistribution,
      luggageDistribution,
      transferCount: reservation.transfers.length,
      transferGroupCount: transferGroups.length,
      transferGroups,
      createdAt: reservation.createdAt.toISOString(),
      expiresAt: reservation.expiresAt.toISOString(),
    };
  }

  // ==================================================
  // PREPARE RESERVATION SEGMENT
  // ==================================================

  private async prepareSegment(
    tx: Prisma.TransactionClient,

    origin: ReservationTransferPoint,

    destination: ReservationTransferPoint,

    dto: CreatePublicReservationSegmentDto,
    validatedAirlineIds: Set<number>,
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

      if (!validatedAirlineIds.has(airlineId)) {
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
        validatedAirlineIds.add(airlineId);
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
