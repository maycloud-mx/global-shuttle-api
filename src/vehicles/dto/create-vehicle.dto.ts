import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class CreateVehicleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPax: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPax: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  luggageCapacity: number;

  @IsOptional()
  @IsString()
  descriptionEs?: string;

  @ValidateIf((_dto, value) => value !== undefined)
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  requiresQuote?: boolean;

  @IsOptional()
  @IsString()
  descriptionEn?: string;

  @IsOptional()
  @IsString()
  image?: string;
}
