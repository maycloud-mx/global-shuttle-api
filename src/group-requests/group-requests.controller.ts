import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import type { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { ApiMessage } from '../http/api-message.decorator.js';

import { GROUP_REQUEST_PERMISSIONS } from './group-request-permissions.js';
import { GroupRequestLinksService } from './group-request-links.service.js';
import { GroupRequestsService } from './group-requests.service.js';

import { CreateGroupRequestDto } from './dto/create-group-request.dto.js';
import { UpdateGroupRequestDto } from './dto/update-group-request.dto.js';
import { ListGroupRequestsDto } from './dto/list-group-requests.dto.js';
import { ChangeGroupRequestStatusDto } from './dto/change-group-request-status.dto.js';
import { ConfirmPassengerListDto } from './dto/confirm-passenger-list.dto.js';

type AuthenticatedRequest = Request & {
  user: {
    id: number;
  };
};

@Controller('admin/group-requests')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class GroupRequestsController {
  constructor(
    private readonly groupRequestsService: GroupRequestsService,
    private readonly groupRequestLinksService: GroupRequestLinksService,
  ) {}

  @Get(':id/passenger-list')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.VIEW)
  @Header('Cache-Control', 'no-store')
  @ApiMessage('Passenger list download URL created')
  downloadPassengerList(@Param('id', ParseIntPipe) id: number) {
    return this.groupRequestLinksService.getPassengerListDownload(id);
  }

  @Patch(':id/passenger-list/confirm')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.CHANGE_STATUS)
  @ApiMessage('Passenger list confirmed successfully')
  confirmPassengerList(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConfirmPassengerListDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestLinksService.confirmPassengerList(
      id,
      request.user.id,
      new Date(dto.uploadedAt),
    );
  }

  @Post()
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.CREATE)
  @ApiMessage('Group request created successfully')
  create(
    @Body() dto: CreateGroupRequestDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestsService.createFromAdmin(dto, request.user.id);
  }

  @Get()
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.LIST)
  @ApiMessage('Group requests retrieved successfully')
  findAll(@Query() query: ListGroupRequestsDto) {
    return this.groupRequestsService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.VIEW)
  @ApiMessage('Group request retrieved successfully')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.groupRequestsService.findOne(id);
  }

  @Patch(':id')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.UPDATE)
  @ApiMessage('Group request updated successfully')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateGroupRequestDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestsService.update(id, dto, request.user.id);
  }

  @Patch(':id/status')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.CHANGE_STATUS)
  @ApiMessage('Group request status updated successfully')
  changeStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ChangeGroupRequestStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestsService.changeStatus(id, dto, request.user.id);
  }
}
