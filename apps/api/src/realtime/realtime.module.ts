import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AccessEventsGateway } from '../access-control/access-events.gateway';

@Global()
@Module({
  imports: [AuthModule],
  providers: [AccessEventsGateway],
  exports: [AccessEventsGateway],
})
export class RealtimeModule {}
