import { Injectable } from '@nestjs/common';
import { metrics, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { AgentCapabilityContext } from './capability.types';

type ActiveCall = {
  span: Span;
  startedAt: number;
};

@Injectable()
export class CapabilityObservabilityService {
  private readonly tracer = trace.getTracer('trainingload.mcp');
  private readonly meter = metrics.getMeter('trainingload.mcp');
  private readonly calls = this.meter.createCounter('mcp.tool.calls');
  private readonly duration = this.meter.createHistogram('mcp.tool.duration', {
    unit: 'ms',
  });
  private readonly output = this.meter.createHistogram('mcp.tool.output_size', {
    unit: 'By',
  });

  start(toolName: string, context: AgentCapabilityContext): ActiveCall {
    const span = this.tracer.startSpan(`mcp.tool.${toolName}`, {
      attributes: {
        'mcp.tool.name': toolName,
        'mcp.client.present': context.clientId != null,
      },
    });
    return { span, startedAt: performance.now() };
  }

  end(
    call: ActiveCall,
    args: {
      toolName: string;
      outcome: 'success' | 'error';
      outputBytes: number;
      reviewSections?: Record<
        'activities' | 'plan' | 'load' | 'comparison' | 'more',
        boolean
      >;
    },
  ) {
    const durationMs = performance.now() - call.startedAt;
    const attributes = {
      'mcp.tool.name': args.toolName,
      'mcp.outcome': args.outcome,
    };
    this.calls.add(1, attributes);
    this.duration.record(durationMs, attributes);
    this.output.record(args.outputBytes, attributes);
    call.span.setAttribute('mcp.output_bytes', args.outputBytes);
    for (const [field, present] of Object.entries(args.reviewSections ?? {})) {
      call.span.setAttribute('mcp.review.' + field, present);
    }
    call.span.setStatus({
      code:
        args.outcome === 'success' ? SpanStatusCode.OK : SpanStatusCode.ERROR,
    });
    call.span.end();
    return durationMs;
  }
}
