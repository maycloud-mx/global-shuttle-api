import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module.js';
import { ActivityTypesModule } from '../activity-types/activity-types.module.js';

import { GroupRequestsController } from './group-requests.controller.js';
import { GroupRequestsPublicController } from './group-requests-public.controller.js';
import { GroupRequestsService } from './group-requests.service.js';

@Module({
  imports: [AuthModule, ActivityTypesModule],
  controllers: [GroupRequestsController, GroupRequestsPublicController],
  providers: [GroupRequestsService],
  exports: [GroupRequestsService],
})
export class GroupRequestsModule {}
