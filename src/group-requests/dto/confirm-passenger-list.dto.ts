import { IsISO8601 } from 'class-validator';

export class ConfirmPassengerListDto {
  @IsISO8601({ strict: true })
  uploadedAt!: string;
}
