import { expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { PublicQuotationService } from './public-quotation.service.js';

it('offers eligible vehicles under custom quote on a route without rates', async () => {
  const bus = {
    id: 7,
    name: 'Bus',
    vehicleType: null,
    minPax: 20,
    maxPax: 50,
    luggageCapacity: 50,
    descriptionEs: null,
    descriptionEn: null,
    image: null,
    requiresQuote: true,
  };
  const findVehicles = vi
    .fn()
    .mockResolvedValue([bus, { ...bus, id: 8, minPax: 20, maxPax: 25 }]);
  const prisma = {
    serviceType: {
      findFirst: vi.fn().mockResolvedValue({
        id: 1,
        name: 'One way',
        code: 'ONE_WAY',
      }),
    },
    transferPoint: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce({
          id: 1,
          name: 'Airport',
          type: 'AIRPORT',
          zoneId: 1,
        })
        .mockResolvedValueOnce({
          id: 2,
          name: 'Hotel',
          type: 'HOTEL',
          zoneId: 2,
        }),
    },
    rate: { findMany: vi.fn().mockResolvedValue([]) },
    vehicle: { findMany: findVehicles },
  };
  const service = new PublicQuotationService(
    prisma as unknown as PrismaService,
  );

  const result = await service.findOptions({
    serviceTypeId: 1,
    originTransferPointId: 1,
    destinationTransferPointId: 2,
    passengers: 30,
  });

  expect(findVehicles).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ status: true, requiresQuote: true }),
    }),
  );
  expect(result.options).toEqual([
    expect.objectContaining({
      vehicle: expect.objectContaining({ id: 7, requiresQuote: true }),
      unitsRequired: 1,
      passengerDistribution: [30],
      rates: [],
    }),
  ]);
});
