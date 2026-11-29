import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PublicQuoteOptionsDto } from './dto/public-quote-options.dto.js';

// ==================================================
// QUOTATION CONFIGURATION
// ==================================================

const GROUP_MIN_PASSENGERS = 20;
const MAX_UNITS_PER_OPTION = 4;

// ==================================================
// TYPES
// ==================================================

interface VehicleCapacityOption {
  unitsRequired: number;
  totalCapacity: number;
  passengerDistribution: number[];
}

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
    // GROUP CLASSIFICATION
    // ==================================================

    const isGroup = passengers >= GROUP_MIN_PASSENGERS;

    // ==================================================
    // FIND AVAILABLE RATES
    // ==================================================

    const rates = await this.prisma.rate.findMany({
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
          status: true,

          minPax: {
            gte: 1,
            lte: passengers,
          },

          maxPax: {
            gte: Math.ceil(passengers / MAX_UNITS_PER_OPTION),
          },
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
            vehicleType: { select: { name: true } },
            minPax: true,
            maxPax: true,
            luggageCapacity: true,
            descriptionEs: true,
            descriptionEn: true,
            image: true,
          },
        },
      },

      orderBy: [{ vehicleId: 'asc' }, { currencyId: 'asc' }],
    });

    // ==================================================
    // GROUP RATES BY VEHICLE
    // ==================================================

    const optionsByVehicle = new Map<number, QuoteOption>();

    for (const rate of rates) {
      const { vehicle, currency, price } = rate;

      let option = optionsByVehicle.get(vehicle.id);

      // Create vehicle option if it does not exist.
      if (!option) {
        const capacity = this.calculateVehicleCapacity(
          passengers,
          vehicle.minPax,
          vehicle.maxPax,
        );

        if (!capacity) {
          continue;
        }

        const { vehicleType, name, ...vehicleDetails } = vehicle;
        option = {
          vehicle: { ...vehicleDetails, name: vehicleType?.name ?? name },
          unitsRequired: capacity.unitsRequired,
          totalCapacity: capacity.totalCapacity,
          passengerDistribution: capacity.passengerDistribution,
          rates: [],
        };

        optionsByVehicle.set(vehicle.id, option);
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

  // ==================================================
  // CALCULATE VEHICLE CAPACITY
  // ==================================================

  private calculateVehicleCapacity(
    passengers: number,
    minPax: number,
    maxPax: number,
  ): VehicleCapacityOption | null {
    // Validate vehicle capacity configuration.
    if (
      !Number.isInteger(passengers) ||
      passengers < 1 ||
      !Number.isInteger(minPax) ||
      !Number.isInteger(maxPax) ||
      minPax < 1 ||
      maxPax < 1 ||
      minPax > maxPax
    ) {
      return null;
    }

    // Calculate minimum number of units required.
    const unitsRequired = Math.ceil(passengers / maxPax);

    // Validate maximum units allowed per option.
    if (unitsRequired > MAX_UNITS_PER_OPTION) {
      return null;
    }

    // Calculate total passenger capacity.
    const totalMinCapacity = unitsRequired * minPax;
    const totalCapacity = unitsRequired * maxPax;

    // Validate minimum and maximum passenger capacity.
    if (passengers < totalMinCapacity || passengers > totalCapacity) {
      return null;
    }

    // Distribute passengers evenly between units.
    const basePassengers = Math.floor(passengers / unitsRequired);

    const remainingPassengers = passengers % unitsRequired;

    const passengerDistribution = Array.from(
      { length: unitsRequired },
      (_, index) => basePassengers + (index < remainingPassengers ? 1 : 0),
    );

    return {
      unitsRequired,
      totalCapacity,
      passengerDistribution,
    };
  }
}
