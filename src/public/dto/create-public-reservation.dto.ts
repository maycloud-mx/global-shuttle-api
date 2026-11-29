import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

// ==================================================
// CUSTOMER INFORMATION
// ==================================================

export class CreatePublicReservationCustomerDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(191)
  email: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  phone: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  countryId: number;
}

// ==================================================
// TRANSFER SEGMENT INFORMATION
// ==================================================

export class CreatePublicReservationSegmentDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  serviceDate: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  serviceTime: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  flightNumber?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  airlineId?: number;
}

// ==================================================
// CREATE PUBLIC RESERVATION
// ==================================================

export class CreatePublicReservationDto {
  // ==================================================
  // QUOTATION INFORMATION
  // ==================================================

  @Type(() => Number)
  @IsInt()
  @Min(1)
  serviceTypeId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rateId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  originTransferPointId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  destinationTransferPointId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  passengers: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  luggage: number = 0;

  // ==================================================
  // EXPECTED PRICE
  // ==================================================

  @IsString()
  @Matches(/^\d{1,10}\.\d{2}$/, {
    message: 'Expected total must be a monetary amount with two decimal places',
  })
  expectedTotal: string;

  // ==================================================
  // CUSTOMER
  // ==================================================

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreatePublicReservationCustomerDto)
  customer: CreatePublicReservationCustomerDto;

  // ==================================================
  // OUTBOUND TRANSFER
  // ==================================================

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreatePublicReservationSegmentDto)
  outbound: CreatePublicReservationSegmentDto;

  // ==================================================
  // RETURN TRANSFER
  // Required when service type is ROUND_TRIP
  // ==================================================

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CreatePublicReservationSegmentDto)
  return?: CreatePublicReservationSegmentDto;
}
