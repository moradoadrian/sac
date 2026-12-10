import { Module } from '@nestjs/common';
import { InvitationsModule } from '../invitations/invitations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AccessControlController } from './access-control.controller';
import { AccessControlService } from './access-control.service';
import { AccessDevicesController } from './access-devices.controller';
import { AccessInfrastructureService } from './access-infrastructure.service';

@Module({
  imports: [InvitationsModule, NotificationsModule],
  controllers: [AccessControlController, AccessDevicesController],
  providers: [AccessControlService, AccessInfrastructureService],
  exports: [AccessControlService, AccessInfrastructureService],
})
export class AccessControlModule {}
