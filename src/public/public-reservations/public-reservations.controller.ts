import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';

import { ApiMessage } from '../../http/api-message.decorator.js';

import { CreatePublicReservationDto } from '../public-catalogs/dto/public-quote-options.dto.js';

import {
  PublicReservationsService,
  type CreatePublicReservationResponse,
} from './public-reservations.service.js';

// ==================================================
// CONTROLLER
// ==================================================

@Controller('public/reservations')
export class PublicReservationsController {
  constructor(
    private readonly publicReservationsService: PublicReservationsService,
  ) {}

  // ==================================================
  // CREATE PUBLIC RESERVATION
  // ==================================================

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiMessage('Reservation created successfully')
  create(
    @Body() dto: CreatePublicReservationDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CreatePublicReservationResponse> {
    return this.publicReservationsService.create(dto, idempotencyKey);
  }
}
