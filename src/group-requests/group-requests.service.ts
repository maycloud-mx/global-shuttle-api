import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  GroupRequestSource,
  GroupRequestStatus,
  Prisma,
} from '../generated/prisma/index.js';

import { PrismaService } from '../prisma/prisma.service.js';

import type { CreateGroupRequestDto } from './dto/create-group-request.dto.js';
import type { UpdateGroupRequestDto } from './dto/update-group-request.dto.js';
import type { ListGroupRequestsDto } from './dto/list-group-requests.dto.js';
import type { ChangeGroupRequestStatusDto } from './dto/change-group-request-status.dto.js';
import { TurnstileService } from '../auth/turnstile.service.js';
import { CreatePublicGroupRequestDto } from './dto/create-public-group-request.dto.js';

const groupRequestInclude = {
  country: {
    select: {
      id: true,
      name: true,
      iso2: true,
      phoneCode: true,
    },
  },
  activityType: {
    select: {
      id: true,
      nameEs: true,
      nameEn: true,
      code: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
  updatedBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
    },
  },
} satisfies Prisma.GroupRequestInclude;

const groupRequestOmit = { passengerListPublicId: true } as const;

@Injectable()
export class GroupRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly turnstile: TurnstileService,
  ) {}

  // Create from administrative panel
  createFromAdmin(dto: CreateGroupRequestDto, userId: number) {
    return this.create(dto, GroupRequestSource.ADMIN, userId);
  }

  // Create from public website
  // Create from public website
  async createFromWeb(dto: CreatePublicGroupRequestDto, remoteIp?: string) {
    await this.turnstile.verify(dto.turnstileToken, {
      expectedAction: 'group_request_submit',
      expectedHostname: 'globalshuttlecancun.com',
      remoteIp,
    });

    return this.create(dto, GroupRequestSource.WEB);
  }
  private async create(
    dto: CreateGroupRequestDto,
    source: GroupRequestSource,
    userId?: number,
  ) {
    await this.ensureCountryIsActive(dto.countryId);
    await this.ensureActivityTypeIsActive(dto.activityTypeId);

    const arrivalDate = this.parseDate(dto.arrivalDate);

    const departureDate = dto.departureDate
      ? this.parseDate(dto.departureDate)
      : null;

    this.validateDates(arrivalDate, departureDate);

    return this.prisma.groupRequest.create({
      data: {
        fullName: dto.fullName.trim(),
        email: dto.email.trim().toLowerCase(),
        phone: dto.phone.trim(),
        countryId: dto.countryId,
        activityTypeId: dto.activityTypeId,
        estimatedPassengers: dto.estimatedPassengers,
        arrivalDate,
        departureDate,
        comments: dto.comments?.trim() || null,
        status: GroupRequestStatus.PENDING,
        source,
        createdById: userId ?? null,
      },
      include: groupRequestInclude,
      omit: groupRequestOmit,
    });
  }

  // List group requests
  async findAll(query: ListGroupRequestsDto) {
    const search = query.search?.trim();

    const arrivalDateFrom = query.arrivalDateFrom
      ? this.parseDate(query.arrivalDateFrom)
      : undefined;

    const arrivalDateTo = query.arrivalDateTo
      ? this.parseDate(query.arrivalDateTo)
      : undefined;

    if (arrivalDateFrom && arrivalDateTo && arrivalDateFrom > arrivalDateTo) {
      throw new BadRequestException('Invalid arrival date range');
    }

    const where: Prisma.GroupRequestWhereInput = {
      status: query.status,
      source: query.source,
      countryId: query.countryId,
      activityTypeId: query.activityTypeId,

      ...(arrivalDateFrom || arrivalDateTo
        ? {
            arrivalDate: {
              gte: arrivalDateFrom,
              lte: arrivalDateTo,
            },
          }
        : {}),

      ...(search
        ? {
            OR: [
              { fullName: { contains: search } },
              { email: { contains: search } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.groupRequest.findMany({
        where,
        include: groupRequestInclude,
        omit: groupRequestOmit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: query.limit,
      }),

      this.prisma.groupRequest.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  // Get group request detail
  async findOne(id: number) {
    const groupRequest = await this.prisma.groupRequest.findUnique({
      where: { id },
      include: groupRequestInclude,
      omit: groupRequestOmit,
    });

    if (!groupRequest) {
      throw new NotFoundException('Group request not found');
    }

    return groupRequest;
  }

  // Update group request
  async update(id: number, dto: UpdateGroupRequestDto, userId: number) {
    const current = await this.findOne(id);

    if (dto.countryId !== undefined && dto.countryId !== current.countryId) {
      await this.ensureCountryIsActive(dto.countryId);
    }

    if (
      dto.activityTypeId !== undefined &&
      dto.activityTypeId !== current.activityTypeId
    ) {
      await this.ensureActivityTypeIsActive(dto.activityTypeId);
    }

    const arrivalDate =
      dto.arrivalDate !== undefined
        ? this.parseDate(dto.arrivalDate)
        : current.arrivalDate;

    const departureDate =
      dto.departureDate === undefined
        ? current.departureDate
        : dto.departureDate === null
          ? null
          : this.parseDate(dto.departureDate);

    this.validateDates(arrivalDate, departureDate);

    return this.prisma.groupRequest.update({
      where: { id },
      data: {
        fullName: dto.fullName?.trim(),
        email: dto.email?.trim().toLowerCase(),
        phone: dto.phone?.trim(),
        countryId: dto.countryId,
        activityTypeId: dto.activityTypeId,
        estimatedPassengers: dto.estimatedPassengers,

        arrivalDate: dto.arrivalDate !== undefined ? arrivalDate : undefined,

        departureDate:
          dto.departureDate !== undefined ? departureDate : undefined,

        comments:
          dto.comments !== undefined ? dto.comments?.trim() || null : undefined,

        updatedById: userId,
      },
      include: groupRequestInclude,
      omit: groupRequestOmit,
    });
  }

  // Change group request status
  async changeStatus(
    id: number,
    dto: ChangeGroupRequestStatusDto,
    userId: number,
  ) {
    const current = await this.findOne(id);

    if (current.status === dto.status) {
      return current;
    }

    return this.prisma.groupRequest.update({
      where: { id },
      data: {
        status: dto.status,
        updatedById: userId,
      },
      include: groupRequestInclude,
      omit: groupRequestOmit,
    });
  }

  // Validate country
  private async ensureCountryIsActive(id: number): Promise<void> {
    const country = await this.prisma.country.findFirst({
      where: {
        id,
        status: true,
      },
      select: {
        id: true,
      },
    });

    if (!country) {
      throw new BadRequestException('Country does not exist or is inactive');
    }
  }

  // Validate activity type
  private async ensureActivityTypeIsActive(id: number): Promise<void> {
    const activityType = await this.prisma.activityType.findFirst({
      where: {
        id,
        status: true,
      },
      select: {
        id: true,
      },
    });

    if (!activityType) {
      throw new BadRequestException(
        'Activity type does not exist or is inactive',
      );
    }
  }

  // Parse date without local timezone conversion
  private parseDate(value: string): Date {
    const date = new Date(`${value}T00:00:00.000Z`);

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException('Invalid date format');
    }

    return date;
  }

  // Validate arrival and departure dates
  private validateDates(arrivalDate: Date, departureDate: Date | null): void {
    if (departureDate && departureDate < arrivalDate) {
      throw new BadRequestException(
        'Departure date cannot be earlier than arrival date',
      );
    }
  }
}
