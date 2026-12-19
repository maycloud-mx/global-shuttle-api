import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

import { CreateGroupRequestDto } from './create-group-request.dto.js';

export class CreatePublicGroupRequestDto extends CreateGroupRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  @Matches(/\S/)
  turnstileToken: string;
}
