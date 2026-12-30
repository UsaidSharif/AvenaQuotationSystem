import { PaymentMethod, PaymentPart } from '../../core/models/domain.models';

export const paymentMethodOptions: ReadonlyArray<{ value: PaymentMethod; label: string }> = [
  { value: 'advance-tt', label: '100% Advance TT' },
  { value: 'tt', label: 'TT (Telegraphic Transfer)' },
  { value: 'lc-at-sight', label: 'Irrevocable LC at Sight' },
  { value: 'usance-lc', label: 'Usance LC' },
  { value: 'cad', label: 'CAD (Cash Against Documents)' },
  { value: 'dp', label: 'D/P (Documents Against Payment)' },
  { value: 'da', label: 'D/A (Documents Against Acceptance)' },
  { value: 'open-account', label: 'Open Account' },
  { value: 'split', label: 'Split payment · multiple methods' },
  { value: 'custom', label: 'Custom wording' },
];

export function paymentMethodLabel(value: PaymentMethod): string {
  return paymentMethodOptions.find(option => option.value === value)?.label ?? 'Custom / Split Payment';
}

export function inferPaymentMethod(value: string): PaymentMethod {
  const normalized = (value || '').trim().toLowerCase();
  if (/^100%\s+advance(?:\s+tt)?$/.test(normalized)) return 'advance-tt';
  if (/usance|deferred/.test(normalized) && /\blc\b|letter of credit/.test(normalized)) return 'usance-lc';
  if (/\blc\b|letter of credit/.test(normalized)) return 'lc-at-sight';
  if (/\bcad\b|cash against documents/.test(normalized)) return 'cad';
  if (/\bd\s*\/\s*p\b|documents against payment/.test(normalized)) return 'dp';
  if (/\bd\s*\/\s*a\b|documents against acceptance/.test(normalized)) return 'da';
  if (/open account/.test(normalized)) return 'open-account';
  if (/\btt\b|telegraphic transfer/.test(normalized)) return 'tt';
  return 'custom';
}

export function isLcPayment(value: PaymentMethod): boolean {
  return value === 'lc-at-sight' || value === 'usance-lc';
}

export function splitError(parts: PaymentPart[] = []): string {
  if (parts.length < 2) return 'Add at least two payment portions.';
  for (const p of parts) {
    if (!p || !paymentMethodOptions.some(o => o.value === p.method && !['custom','split'].includes(o.value))
      || !Number.isFinite(p.percent) || p.percent <= 0 || p.percent > 100
      || typeof p.trigger !== 'string' || !p.trigger.trim()) return 'Each portion needs a method, positive percentage and payment trigger.';
    if (!Number.isInteger(p.days) || p.days < 0 || (['advance-tt','lc-at-sight'].includes(p.method) && p.days !== 0)
      || (['usance-lc','da','open-account'].includes(p.method) && !p.days)) return 'Check the credit days for each payment method.';
  }
  return Math.abs(parts.reduce((sum,p) => sum + p.percent,0) - 100) > 0.000001 ? 'Payment portions must total 100%.' : '';
}

export function splitWording(parts: PaymentPart[]): string {
  return parts.map(p => {
    const method = p.method === 'advance-tt' ? 'advance TT' : p.method === 'tt' ? 'TT' : paymentMethodLabel(p.method).split(' (')[0];
    return (p.percent ?? 0) + '% ' + method + (p.days ? ' · ' + p.days + ' days' : '') + ' (' + p.trigger.trim() + ')';
  }).join(' + ');
}
