import { Global, Module } from '@nestjs/common';
import { TenantPolicyService } from './tenant-policy.service';
import { SessionRevocationService } from './session-revocation.service';

@Global()
@Module({
  providers: [TenantPolicyService, SessionRevocationService],
  exports: [TenantPolicyService, SessionRevocationService],
})
export class PoliciesModule {}
