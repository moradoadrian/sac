import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResidentialsController } from './residentials.controller';
import { ResidentialsService } from './residentials.service';

@Module({
  imports: [AuthModule],
  controllers: [ResidentialsController],
  providers: [ResidentialsService],
  exports: [ResidentialsService],
})
export class ResidentialsModule {}
