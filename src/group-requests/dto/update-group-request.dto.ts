import {
  IsDateString,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateGroupRequestDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(/\S/)
  fullName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEmail()
  @MaxLength(191)
  email?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MinLength(5)
  @MaxLength(30)
  @Matches(/^\+?[0-9\s().-]+$/)
  phone?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  countryId?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  activityTypeId?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100000)
  estimatedPassengers?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  arrivalDate?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  departureDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  comments?: string | null;
}
