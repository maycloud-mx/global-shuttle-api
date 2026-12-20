import {
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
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

type AuthenticatedRequest = Request & {
  user: {
    id: number;
  };
};

@Controller('admin/group-requests/:groupRequestId/links')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class GroupRequestLinksController {
  constructor(
    private readonly groupRequestLinksService: GroupRequestLinksService,
  ) {}

  // Generate link
  @Post()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.UPDATE)
  @ApiMessage('Group request link generated successfully')
  generate(
    @Param('groupRequestId', ParseIntPipe)
    groupRequestId: number,

    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestLinksService.generate(
      groupRequestId,
      request.user.id,
    );
  }

  // List links
  @Get()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.VIEW)
  @ApiMessage('Group request links retrieved successfully')
  findAll(
    @Param('groupRequestId', ParseIntPipe)
    groupRequestId: number,
  ) {
    return this.groupRequestLinksService.findAll(groupRequestId);
  }

  // Reactivate link
  @Patch(':linkId/reactivate')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.UPDATE)
  @ApiMessage('Group request link reactivated successfully')
  reactivate(
    @Param('groupRequestId', ParseIntPipe)
    groupRequestId: number,

    @Param('linkId', ParseIntPipe)
    linkId: number,

    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestLinksService.reactivate(
      groupRequestId,
      linkId,
      request.user.id,
    );
  }

  // Revoke link
  @Patch(':linkId/revoke')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions(GROUP_REQUEST_PERMISSIONS.UPDATE)
  @ApiMessage('Group request link revoked successfully')
  revoke(
    @Param('groupRequestId', ParseIntPipe)
    groupRequestId: number,

    @Param('linkId', ParseIntPipe)
    linkId: number,

    @Req() request: AuthenticatedRequest,
  ) {
    return this.groupRequestLinksService.revoke(
      groupRequestId,
      linkId,
      request.user.id,
    );
  }
}
