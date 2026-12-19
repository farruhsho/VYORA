import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JobHandler, type JobHandlerOf } from '../jobs/job-handler';
import { MetricsService } from '../metrics/metrics.service';
import { AUDIT_CHAIN_CHECK, PortsService, type AuditChainCheckPort } from '../ports/ports';

export interface AuditChainReport {
  checked: number;
  breaks: { seq: string; problem: string }[];
}

/** Recomputes the hash chain of the audit log in the database (BR-857). */
@Injectable()
export class AuditChainService {
  constructor(private readonly prisma: PrismaService) {}

  async verify(): Promise<AuditChainReport> {
    const breaks = await this.prisma.$queryRaw<{ seq: bigint; problem: string }[]>`
      SELECT seq, problem FROM app_audit_chain_breaks(0) ORDER BY seq LIMIT 100`;
    return {
      checked: await this.prisma.auditLog.count(),
      breaks: breaks.map(({ seq, problem }) => ({ seq: seq.toString(), problem })),
    };
  }
}

@Injectable()
@JobHandler('audit.verify-chain')
export class AuditChainHandler implements JobHandlerOf<'audit.verify-chain'> {
  private readonly logger = new Logger('AuditChain');

  constructor(
    private readonly chain: AuditChainService,
    private readonly metrics: MetricsService,
    private readonly ports: PortsService,
  ) {}

  async handle(): Promise<void> {
    // With `admin`, the check records its result for A31 and mails the owners on a break (BR-857, BR-858).
    const recorded = this.ports.find<AuditChainCheckPort>(AUDIT_CHAIN_CHECK);
    if (recorded) {
      await recorded.check();
      return;
    }
    const { checked, breaks } = await this.chain.verify();
    if (breaks.length > 0) this.metrics.alert('audit.chain-broken', { checked, breaks: breaks.slice(0, 10) });
    else this.logger.log({ checked }, 'The audit chain is intact');
  }
}
