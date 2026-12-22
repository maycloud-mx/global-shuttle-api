import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/index.js';
import { PrismaService } from '../../prisma/prisma.service.js';

import {
  calculateVehicleCapacity,
  MAX_UNITS_PER_OPTION,
  type VehicleCapacityOption,
} from '../../reservation-common/vehicle-capacity.utils.js';

import {
  validateReservationServiceType,
  validateTransferRoute,
} from '../../reservation-common/reservation-segment.utils.js';

import type { PublicQuoteOptionsDto } from './dto/public-quote-options.dto.js';

// ==================================================
// QUOTATION CONFIGURATION
// ==================================================

const GROUP_MIN_PASSENGERS = 20;

const quoteVehicleSelect = {
  id: true,
  name: true,
  vehicleType: { select: { name: true } },
  minPax: true,
  maxPax: true,
  luggageCapacity: true,
  descriptionEs: true,
  descriptionEn: true,
  image: true,
  requiresQuote: true,
} satisfies Prisma.VehicleSelect;

type SelectedQuoteVehicle = Prisma.VehicleGetPayload<{
  select: typeof quoteVehicleSelect;
}>;

// ==================================================
// TYPES
// ==================================================

export interface QuoteServiceType {
  id: number;
  name: string;
  code: string;
}

export interface QuoteTransferPoint {
  id: number;
  name: string;
  type: 'HOTEL' | 'AIRPORT';
}

export interface QuoteCurrency {
  id: number;
  name: string;
  code: string;
}

export interface QuoteVehicle {
  id: number;
  name: string;
  minPax: number;
  maxPax: number;
  luggageCapacity: number;
  descriptionEs: string | null;
  descriptionEn: string | null;
  image: string | null;
  requiresQuote: boolean;
}

export interface QuoteRate {
  rateId: number;
  unitPrice: string;
  totalPrice: string;
  currency: QuoteCurrency;
}

export interface QuoteOption extends VehicleCapacityOption {
  vehicle: QuoteVehicle;
  rates: QuoteRate[];
}

export interface PublicQuoteOptionsResponse {
  serviceType: QuoteServiceType;
  origin: QuoteTransferPoint;
  destination: QuoteTransferPoint;
  passengers: number;
  isGroup: boolean;
  options: QuoteOption[];
}

// ==================================================
// SERVICE
// ==================================================

@Injectable()
export class PublicQuotationService {
  constructor(private readonly prisma: PrismaService) {}

  // ==================================================
  // FIND QUOTE OPTIONS
  // ==================================================

  async findOptions(
    dto: PublicQuoteOptionsDto,
  ): Promise<PublicQuoteOptionsResponse> {
    const {
      serviceTypeId,
      originTransferPointId,
      destinationTransferPointId,
      passengers,
    } = dto;

    // ==================================================
    // VALIDATE ROUTE
    // ==================================================

    if (originTransferPointId === destinationTransferPointId) {
      throw new BadRequestException(
        'Origin and destination transfer points must be different',
      );
    }

    // ==================================================
    // FIND ACTIVE CATALOGS
    // ==================================================

    const [serviceType, origin, destination] = await Promise.all([
      this.prisma.serviceType.findFirst({
        where: {
          id: serviceTypeId,
          status: true,
        },

        select: {
          id: true,
          name: true,
          code: true,
        },
      }),

      this.prisma.transferPoint.findFirst({
        where: {
          id: originTransferPointId,
          status: true,

          zone: {
            status: true,
          },
        },

        select: {
          id: true,
          name: true,
          type: true,
          zoneId: true,
        },
      }),

      this.prisma.transferPoint.findFirst({
        where: {
          id: destinationTransferPointId,
          status: true,

          zone: {
            status: true,
          },
        },

        select: {
          id: true,
          name: true,
          type: true,
          zoneId: true,
        },
      }),
    ]);

    // ==================================================
    // VALIDATE CATALOGS
    // ==================================================

    if (!serviceType) {
      throw new NotFoundException('Active service type not found');
    }

    if (!origin) {
      throw new NotFoundException('Active origin transfer point not found');
    }

    if (!destination) {
      throw new NotFoundException(
        'Active destination transfer point not found',
      );
    }

    // ==================================================
    // VALIDATE SERVICE TYPE AND ROUTE
    // ==================================================

    validateReservationServiceType(serviceType.code);

    validateTransferRoute(origin.type, destination.type);

    // ==================================================
    // GROUP CLASSIFICATION
    // ==================================================

    const isGroup = passengers >= GROUP_MIN_PASSENGERS;

    // ==================================================
    // FIND AVAILABLE RATES
    // ==================================================

    const eligibleVehicle = {
      status: true,
      minPax: { gte: 1, lte: passengers },
      maxPax: { gte: Math.ceil(passengers / MAX_UNITS_PER_OPTION) },
    };

    const ratesQuery = this.prisma.rate.findMany({
      where: {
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
          ...eligibleVehicle,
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
          select: quoteVehicleSelect,
        },
      },

      orderBy: [{ vehicleId: 'asc' }, { currencyId: 'asc' }],
    });

    const [rates, customQuoteVehicles] = await Promise.all([
      ratesQuery,
      this.prisma.vehicle.findMany({
        where: { ...eligibleVehicle, requiresQuote: true },
        select: quoteVehicleSelect,
      }),
    ]);

    // ==================================================
    // GROUP RATES BY VEHICLE
    // ==================================================

    const optionsByVehicle = new Map<number, QuoteOption>();

    const getVehicleOption = (vehicle: SelectedQuoteVehicle) => {
      const existing = optionsByVehicle.get(vehicle.id);
      if (existing) {
        return existing;
      }

      const capacity = calculateVehicleCapacity(
        passengers,
        vehicle.minPax,
        vehicle.maxPax,
      );

      if (!capacity) {
        return;
      }

      const { vehicleType, name, ...vehicleDetails } = vehicle;
      const option: QuoteOption = {
        vehicle: { ...vehicleDetails, name: vehicleType?.name ?? name },
        ...capacity,
        rates: [],
      };

      optionsByVehicle.set(vehicle.id, option);
      return option;
    };

    for (const vehicle of customQuoteVehicles) {
      getVehicleOption(vehicle);
    }

    for (const rate of rates) {
      const { vehicle, currency, price } = rate;
      const option = getVehicleOption(vehicle);
      if (!option || option.vehicle.requiresQuote) {
        continue;
      }

      // Calculate total price using Prisma Decimal.

      const totalPrice = price.mul(option.unitsRequired);

      // Add rate to the corresponding vehicle.

      option.rates.push({
        rateId: rate.id,
        unitPrice: price.toFixed(2),
        totalPrice: totalPrice.toFixed(2),
        currency,
      });
    }

    // ==================================================
    // SORT QUOTATION OPTIONS
    // ==================================================

    const options = Array.from(optionsByVehicle.values()).sort(
      (a, b) =>
        a.unitsRequired - b.unitsRequired ||
        a.totalCapacity - b.totalCapacity ||
        a.vehicle.id - b.vehicle.id,
    );

    // ==================================================
    // RESPONSE
    // ==================================================

    return {
      serviceType,

      origin: {
        id: origin.id,
        name: origin.name,
        type: origin.type,
      },

      destination: {
        id: destination.id,
        name: destination.name,
        type: destination.type,
      },

      passengers,
      isGroup,
      options,
    };
  }
}
