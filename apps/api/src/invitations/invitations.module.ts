import { Module } from '@nestjs/common';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { QrTokenService } from './qr-token.service';

@Module({
  controllers: [InvitationsController],
  providers: [InvitationsService, QrTokenService],
  exports: [InvitationsService, QrTokenService],
})
export class InvitationsModule {}
