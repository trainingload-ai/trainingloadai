import { GoneException } from '@nestjs/common';
import { PlanTemplateController } from '../plan-template.controller';
import { PLAN_TEMPLATE_APPEND_PRIMARY_INTENT } from '../dto/instantiate-plan-template.dto';

describe('PlanTemplateController (RO01A: explicit APPEND_PRIMARY intent guard)', () => {
  const token = 'a'.repeat(48);

  it('rejects legacy instantiate requests missing intent with 410 Gone', () => {
    const templates = { instantiate: jest.fn() };
    const controller = new PlanTemplateController(templates as any);

    expect(() =>
      controller.instantiate('user-1', 'first-5k', { previewToken: token }),
    ).toThrow(GoneException);
    expect(templates.instantiate).not.toHaveBeenCalled();
  });

  it('rejects wrong intent values with 410 Gone', () => {
    const templates = { instantiate: jest.fn() };
    const controller = new PlanTemplateController(templates as any);

    expect(() =>
      controller.instantiate('user-1', 'first-5k', {
        previewToken: token,
        intent: 'CREATE_DRAFT',
      }),
    ).toThrow(GoneException);
    expect(templates.instantiate).not.toHaveBeenCalled();
  });

  it('delegates to service when intent is APPEND_PRIMARY', async () => {
    const templates = {
      instantiate: jest.fn().mockResolvedValue({
        plan: { id: 'primary-1', title: 'Primary', status: 'ACTIVE' },
        reused: false,
      }),
    };
    const controller = new PlanTemplateController(templates as any);

    const result = await controller.instantiate('user-1', 'first-5k', {
      previewToken: token,
      intent: PLAN_TEMPLATE_APPEND_PRIMARY_INTENT,
    });
    expect(templates.instantiate).toHaveBeenCalledWith(
      'user-1',
      'first-5k',
      token,
    );
    expect(result.plan.status).toBe('ACTIVE');
  });
});
