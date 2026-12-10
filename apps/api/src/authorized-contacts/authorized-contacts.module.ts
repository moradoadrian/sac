import { Module } from '@nestjs/common';
import { AuthorizedContactsController } from './authorized-contacts.controller';
import { AuthorizedContactsService } from './authorized-contacts.service';

@Module({
  controllers: [AuthorizedContactsController],
  providers: [AuthorizedContactsService],
  exports: [AuthorizedContactsService],
})
export class AuthorizedContactsModule {}
