import { AUDIT_CHAIN_CHECK, type AuditChainCheckPort, type PortsService } from '../ports/ports';
import type { MetricsService } from '../metrics/metrics.service';
import { AuditChainHandler, type AuditChainReport, type AuditChainService } from './audit-chain';

/** The nightly `audit.verify-chain` job: through the AUDIT_CHAIN_CHECK port when AdminModule provides it, else alone. */
describe('AuditChainHandler', () => {
  const broken: AuditChainReport = { checked: 12, breaks: [{ seq: '7', problem: 'hash' }] };

  function handlerWith(port: AuditChainCheckPort | null, report: AuditChainReport = broken) {
    const verify = jest.fn<Promise<AuditChainReport>, []>().mockResolvedValue(report);
    const alert = jest.fn();
    const find = jest.fn().mockReturnValue(port);
    const handler = new AuditChainHandler(
      { verify } as unknown as AuditChainService,
      { alert } as unknown as MetricsService,
      { find } as unknown as PortsService,
    );
    return { handler, verify, alert, find };
  }

  it('lets the port check, record and alert, and does not verify a second time', async () => {
    const check = jest.fn<Promise<unknown>, []>().mockResolvedValue(null);
    const { handler, verify, alert, find } = handlerWith({ check });
    await handler.handle();
    expect(find).toHaveBeenCalledWith(AUDIT_CHAIN_CHECK);
    expect(check).toHaveBeenCalledTimes(1);
    expect(verify).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });

  it('fails the job when the port fails, so the queue retries it', async () => {
    const check = jest.fn<Promise<unknown>, []>().mockRejectedValue(new Error('database down'));
    const { handler } = handlerWith({ check });
    await expect(handler.handle()).rejects.toThrow('database down');
  });

  it('without the port verifies alone and raises the metrics alarm on a break', async () => {
    const { handler, verify, alert } = handlerWith(null);
    await handler.handle();
    expect(verify).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('audit.chain-broken', { checked: 12, breaks: broken.breaks });
  });

  it('without the port raises no alarm for an intact chain', async () => {
    const { handler, alert } = handlerWith(null, { checked: 12, breaks: [] });
    await handler.handle();
    expect(alert).not.toHaveBeenCalled();
  });
});
