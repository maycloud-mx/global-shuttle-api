import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { ApiMessage } from '../http/api-message.decorator.js';

import { ACTIVITY_TYPE_PERMISSIONS } from './activity-type-permissions.js';
import { ActivityTypesService } from './activity-types.service.js';

import { ChangeActivityTypeStatusDto } from './dto/change-activity-type-status.dto.js';
import { CreateActivityTypeDto } from './dto/create-activity-type.dto.js';
import { ListActivityTypesDto } from './dto/list-activity-type.dto.js';
import { UpdateActivityTypeDto } from './dto/update-activity-type.dto.js';

@Controller('admin/activity-types')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ActivityTypesController {
  constructor(private readonly activityTypesService: ActivityTypesService) {}

  @Post()
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.CREATE)
  @ApiMessage('Activity type created successfully')
  create(@Body() dto: CreateActivityTypeDto) {
    return this.activityTypesService.create(dto);
  }

  @Get()
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.LIST)
  @ApiMessage('Activity types retrieved successfully')
  findAll(@Query() query: ListActivityTypesDto) {
    return this.activityTypesService.findAll(query);
  }

  @Get('options')
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.LIST)
  @ApiMessage('Activity type options retrieved successfully')
  findOptions() {
    return this.activityTypesService.findOptions();
  }

  @Get(':id')
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.VIEW)
  @ApiMessage('Activity type retrieved successfully')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.activityTypesService.findOne(id);
  }

  @Patch(':id')
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.UPDATE)
  @ApiMessage('Activity type updated successfully')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateActivityTypeDto,
  ) {
    return this.activityTypesService.update(id, dto);
  }

  @Patch(':id/status')
  @RequirePermissions(ACTIVITY_TYPE_PERMISSIONS.CHANGE_STATUS)
  @ApiMessage('Activity type status updated successfully')
  changeStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ChangeActivityTypeStatusDto,
  ) {
    return this.activityTypesService.changeStatus(id, dto);
  }
}
