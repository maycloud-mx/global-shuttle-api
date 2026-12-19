import { Body, Controller, Get, Ip, Post } from '@nestjs/common';

import { RATE_LIMIT_POLICIES } from '../auth/rate-limit.config.js';
import { RateLimit } from '../auth/rate-limit.decorator.js';

import { ApiMessage } from '../http/api-message.decorator.js';
import { ActivityTypesService } from '../activity-types/activity-types.service.js';

import { GroupRequestsService } from './group-requests.service.js';
import { CreatePublicGroupRequestDto } from './dto/create-public-group-request.dto.js';

@Controller('public/group-requests')
export class GroupRequestsPublicController {
  constructor(
    private readonly groupRequestsService: GroupRequestsService,
    private readonly activityTypesService: ActivityTypesService,
  ) {}

  @Post()
  @RateLimit(RATE_LIMIT_POLICIES.groupRequestSubmission)
  @ApiMessage('Group request submitted successfully')
  async create(@Body() dto: CreatePublicGroupRequestDto, @Ip() ip?: string) {
    await this.groupRequestsService.createFromWeb(dto, ip);

    return {
      submitted: true,
    };
  }

  @Get('activity-types')
  @RateLimit(RATE_LIMIT_POLICIES.standard)
  @ApiMessage('Activity types retrieved successfully')
  findActivityTypes() {
    return this.activityTypesService.findOptions();
  }
}
