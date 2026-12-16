import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/index.js';
import { PrismaService } from '../prisma/prisma.service.js';

import type { ChangeActivityTypeStatusDto } from './dto/change-activity-type-status.dto.js';
import type { CreateActivityTypeDto } from './dto/create-activity-type.dto.js';
import type { ListActivityTypesDto } from './dto/list-activity-type.dto.js';
import type { UpdateActivityTypeDto } from './dto/update-activity-type.dto.js';

@Injectable()
export class ActivityTypesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateActivityTypeDto) {
    try {
      return await this.prisma.activityType.create({
        data: {
          nameEs: dto.nameEs.trim(),
          nameEn: dto.nameEn.trim(),
          code: dto.code.trim().toUpperCase(),
          sortOrder: dto.sortOrder ?? 0,
        },
      });
    } catch (error) {
      this.handleUniqueConstraint(error);
      throw error;
    }
  }

  async findAll(query: ListActivityTypesDto) {
    const search = query.search?.trim();

    const where: Prisma.ActivityTypeWhereInput = {
      status: query.status,
      ...(search
        ? {
            OR: [
              { nameEs: { contains: search } },
              { nameEn: { contains: search } },
              { code: { contains: search } },
            ],
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.activityType.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }, { id: 'asc' }],
        skip,
        take: query.limit,
      }),
      this.prisma.activityType.count({ where }),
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

  async findOne(id: number) {
    const activityType = await this.prisma.activityType.findUnique({
      where: { id },
    });

    if (!activityType) {
      throw new NotFoundException('Activity type not found');
    }

    return activityType;
  }

  findOptions() {
    return this.prisma.activityType.findMany({
      where: { status: true },
      select: {
        id: true,
        nameEs: true,
        nameEn: true,
        code: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }, { id: 'asc' }],
    });
  }

  async update(id: number, dto: UpdateActivityTypeDto) {
    await this.ensureActivityTypeExists(id);

    try {
      return await this.prisma.activityType.update({
        where: { id },
        data: {
          nameEs: dto.nameEs?.trim(),
          nameEn: dto.nameEn?.trim(),
          code: dto.code?.trim().toUpperCase(),
          sortOrder: dto.sortOrder,
        },
      });
    } catch (error) {
      this.handleUniqueConstraint(error);
      throw error;
    }
  }

  async changeStatus(id: number, dto: ChangeActivityTypeStatusDto) {
    await this.ensureActivityTypeExists(id);

    return this.prisma.activityType.update({
      where: { id },
      data: {
        status: dto.status,
      },
    });
  }

  private async ensureActivityTypeExists(id: number): Promise<void> {
    const activityType = await this.prisma.activityType.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!activityType) {
      throw new NotFoundException('Activity type not found');
    }
  }

  private handleUniqueConstraint(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('Activity type code is already in use');
    }
  }
}
