import { Controller, Get, Header } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { RuntimeCapabilityService } from './runtime-capability.service';
import { RawResponse } from '@/response-envelope';

@RawResponse()
@Controller('/api/runtime')
export class RuntimeCapabilityController {
  constructor(private readonly capabilities: RuntimeCapabilityService) {}

  @Get('/capabilities')
  @Header('Cache-Control', 'private, max-age=300, stale-while-revalidate=600')
  @AllowAnonymous()
  getCapabilities() {
    return this.capabilities.snapshot();
  }
}
