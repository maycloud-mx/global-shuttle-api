import { IsEnum } from 'class-validator';

import { GroupRequestStatus } from '../../generated/prisma/index.js';

export class ChangeGroupRequestStatusDto {
  @IsEnum(GroupRequestStatus)
  status: GroupRequestStatus;
}
