import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { RATE_LIMIT_POLICIES } from '../auth/rate-limit.config.js';
import { RateLimit } from '../auth/rate-limit.decorator.js';

import { ApiMessage } from '../http/api-message.decorator.js';
import { ActivityTypesService } from '../activity-types/activity-types.service.js';

import { GroupRequestLinksService } from './group-request-links.service.js';
import {
  PASSENGER_LIST_MAX_BYTES,
  readPassengerListTemplate,
} from './group-request-passenger-list.js';
import { GroupRequestsService } from './group-requests.service.js';
import { AccessGroupRequestDto } from './dto/access-group-request.dto.js';
import { CreatePublicGroupRequestDto } from './dto/create-public-group-request.dto.js';

@Controller('public/group-requests')
export class GroupRequestsPublicController {
  constructor(
    private readonly groupRequestsService: GroupRequestsService,
    private readonly activityTypesService: ActivityTypesService,
    private readonly groupRequestLinksService: GroupRequestLinksService,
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

  @Post('access')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit(RATE_LIMIT_POLICIES.tokenValidation)
  @ApiMessage('Group request access granted')
  access(@Body() dto: AccessGroupRequestDto) {
    return this.groupRequestLinksService.access(dto.token);
  }

  @Post('template')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit(RATE_LIMIT_POLICIES.tokenValidation)
  async downloadTemplate(@Body() dto: AccessGroupRequestDto) {
    await this.groupRequestLinksService.access(dto.token);

    const template = await readPassengerListTemplate();

    return new StreamableFile(template, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="passenger-list.xlsx"',
      length: template.length,
    });
  }

  @Post('passenger-list')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit(RATE_LIMIT_POLICIES.groupRequestSubmission)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: PASSENGER_LIST_MAX_BYTES,
        files: 1,
        fields: 1,
        fieldSize: 128,
      },
    }),
  )
  @ApiMessage('Passenger list saved successfully')
  uploadPassengerList(
    @Body() dto: AccessGroupRequestDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.groupRequestLinksService.uploadPassengerList(dto.token, file);
  }

  @Delete('passenger-list')
  @Header('Cache-Control', 'no-store')
  @RateLimit(RATE_LIMIT_POLICIES.groupRequestSubmission)
  @ApiMessage('Passenger list removed successfully')
  removePassengerList(@Body() dto: AccessGroupRequestDto) {
    return this.groupRequestLinksService.removePassengerList(dto.token);
  }

  @Get('activity-types')
  @RateLimit(RATE_LIMIT_POLICIES.standard)
  @ApiMessage('Activity types retrieved successfully')
  findActivityTypes() {
    return this.activityTypesService.findOptions();
  }
}
