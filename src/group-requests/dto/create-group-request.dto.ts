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
} from 'class-validator';

export class CreateGroupRequestDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(/\S/)
  fullName: string;

  @IsEmail()
  @MaxLength(191)
  email: string;

  @IsString()
  @MinLength(5)
  @MaxLength(30)
  @Matches(/^\+?[0-9\s().-]+$/)
  phone: string;

  @IsInt()
  @Min(1)
  countryId: number;

  @IsInt()
  @Min(1)
  activityTypeId: number;

  @IsInt()
  @Min(1)
  @Max(100000)
  estimatedPassengers: number;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  arrivalDate: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  departureDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  comments?: string | null;
}
