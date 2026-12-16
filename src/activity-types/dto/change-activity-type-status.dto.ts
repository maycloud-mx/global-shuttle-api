import { IsBoolean } from 'class-validator';

export class ChangeActivityTypeStatusDto {
  @IsBoolean()
  status: boolean;
}
