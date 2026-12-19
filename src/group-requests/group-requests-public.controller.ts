import { Body, Controller, Get, Post } from '@nestjs/common';

import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import { UseGuards } from '@nestjs/common';

import { ApiMessage } from '../http/api-message.decorator.js';
import { ActivityTypesService } from '../activity-types/activity-types.service.js';

import { GroupRequestsService } from './group-requests.service.js';
import { CreateGroupRequestDto } from './dto/create-group-request.dto.js';

@Controller('public/group-requests')
export class GroupRequestsPublicController {
  constructor(
    private readonly groupRequestsService: GroupRequestsService,
    private readonly activityTypesService: ActivityTypesService,
  ) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({
    default: {
      limit: 5,
      ttl: 60000,
    },
  })
  @ApiMessage('Group request submitted successfully')
  async create(@Body() dto: CreateGroupRequestDto) {
    await this.groupRequestsService.createFromWeb(dto);

    return {
      submitted: true,
    };
  }

  @Get('activity-types')
  @ApiMessage('Activity types retrieved successfully')
  findActivityTypes() {
    return this.activityTypesService.findOptions();
  }
}
