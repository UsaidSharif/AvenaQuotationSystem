export const stages = ['Confirmed','In production','Ready','On hold','Cancelled'] as const;
export interface Tracking {
  lastSerial?: number;
  stage: typeof stages[number];
  due: string;
  notes: string;
  shipments: Shipment[];
  history: { at: string; text: string }[];
}

function shipmentFields(id: string, quantity: number) {
  return { id, quantity, carrier:'', booking:'', vessel:'', voyage:'', bill:'', containers:'', seals:'',
    etd:'', eta:'', departed:'', arrived:'', delivered:'', location:'', notes:'' };
}
type Load = ReturnType<typeof shipmentFields> & {
  amounts?: number[];
  invoiceFreight?:string; invoiceInsurance?:string; invoiceAdvance?:string;
  creditNumber?:string; creditDate?:string; issuingBank?:string;
  containerPlan?:string; lotDetails?:string; checklist?:string[];
  marks?: string; mode?: string; stuffing?: string; vgm?: number;
};
export type Shipment = Load & {
  serial?: number;
  issued?: { invoice?: Load; packing?: Load; po: string; invoiceDate: string; packingDate: string };
};
export function emptyShipment(id: string, quantity: number): Shipment {
  return shipmentFields(id,quantity);
}

export function numberLoads(t: Tracking) {
  let next = Math.max(t.lastSerial ?? 0,...t.shipments.map(s => s.serial ?? 0));
  for (const s of t.shipments) s.serial ??= ++next;
  t.lastSerial = next;
}

export function localDay(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

export function shipmentStatus(s: Shipment) {
  return s.delivered ? 'Delivered' : s.arrived ? 'Arrived' : s.departed ? 'In transit'
    : s.booking ? 'Booked' : 'Planned';
}

export function delay(s: Shipment, today: string): string {
  if (s.arrived || s.delivered) return '';
  if (s.eta && s.eta < today) return 'Arrival overdue';
  if (!s.departed && s.etd && s.etd < today) return 'Departure overdue';
  return '';
}

const round = (n: number) => Number(n.toFixed(6));

export function orderSummary(t: Tracking | undefined, total: number, today: string) {
  const loads = t?.shipments ?? [];
  const sum = (items: Shipment[]) => round(items.reduce((n,s) => n + (s.quantity || 0),0));
  const allocated = sum(loads);
  const delivered = sum(loads.filter(s => s.delivered));
  const stage = t?.stage ?? 'Confirmed';
  const status = stage === 'Cancelled' ? stage : total > 0 && delivered === total ? 'Delivered'
    : stage === 'On hold' ? stage : delivered > 0 ? 'Part delivered'
    : loads.some(s => s.departed && !s.arrived) ? 'In transit'
    : loads.some(s => s.arrived) ? 'Arrived' : stage;
  const closed = status === 'Cancelled' || status === 'Delivered';
  const late = !closed && (!!t?.due && t.due < today || loads.some(s => delay(s,today)));
  return {status, allocated, delivered, remaining:round(total-allocated), closed, late};
}

function validDate(text: string): boolean {
  return text === '' || (typeof text === 'string' && /^\d{4}-\d\d-\d\d$/.test(text)
    && Number.isFinite(Date.parse(text)) && new Date(text).toISOString().slice(0,10) === text);
}

export function partialAllowed(value: string): boolean {
  return /^(allowed|yes|permitted)\b/i.test((value ?? '').trim());
}

export function trackingError(t: Tracking, total: number, partial: boolean, today: string): string {
  if (!t || !stages.includes(t.stage) || !validDate(t.due) || typeof t.notes !== 'string' ||
      !Array.isArray(t.shipments) || !Array.isArray(t.history) ||
      t.history.some(e => !e || typeof e.text !== 'string' || typeof e.at !== 'string' || !Number.isFinite(Date.parse(e.at)))) {
    return 'Invalid order information or history.';
  }
  const ids = new Set<string>();
  const serials = new Set<number>();
  if (t.lastSerial !== undefined && (!Number.isSafeInteger(t.lastSerial) || t.lastSerial < 0)) return 'Invalid shipment counter.';
  for (const [i,s] of t.shipments.entries()) {
    const prefix = 'Shipment ' + (s?.serial ?? i+1) + ' · ';
    if (!s || Object.entries(emptyShipment('',0)).some(([k,v]) => typeof s[k as keyof Shipment] !== typeof v)
      || !s.id.trim() || ids.has(s.id)) return prefix + 'Invalid or duplicate shipment record.';
    ids.add(s.id);
    if([s,s.issued?.invoice,s.issued?.packing].some(load=>load&&
      [load.invoiceFreight,load.invoiceInsurance,load.invoiceAdvance,load.creditNumber,load.creditDate,load.issuingBank,load.containerPlan,load.lotDetails].some(x=>x!==undefined&&typeof x!=='string'))||
      (s.checklist!==undefined&&(!Array.isArray(s.checklist)||s.checklist.some(x=>typeof x!=='string'))))return prefix+'Invalid export details.';
    if (s.serial !== undefined) {
      if (!Number.isSafeInteger(s.serial) || s.serial < 1 || serials.has(s.serial)) return prefix + 'Invalid shipment number.';
      serials.add(s.serial);
    }
    if ((s.marks !== undefined && typeof s.marks !== 'string') || (s.mode !== undefined && typeof s.mode !== 'string') ||
        !validDate(s.stuffing ?? '') || (s.vgm != null && (!Number.isFinite(s.vgm) || s.vgm < 0))) return prefix + 'Invalid packing details.';
    if (s.issued !== undefined) {
      const f = s.issued;
      if (!s.serial || !f || typeof f.po !== 'string' || !validDate(f.invoiceDate) || !validDate(f.packingDate) ||
          !(f.invoiceDate || f.packingDate) || !!f.invoice !== !!f.invoiceDate || !!f.packing !== !!f.packingDate) {
        return prefix + 'Invalid issued documents.';
      }
      for (const load of [f.invoice,f.packing]) {
        if (load !== undefined && (!load || 'issued' in Object(load) || load.id !== s.id || load.quantity !== s.quantity ||
          trackingError({stage:'Confirmed',due:'',notes:'',history:[],shipments:[load]},s.quantity,true,today))) {
          return prefix + 'Invalid shipment snapshot.';
        }
      }
    }
    if (!Number.isFinite(s.quantity) || s.quantity <= 0 || round(s.quantity) !== s.quantity) return prefix + 'Enter a positive quantity in MT (up to six decimals).';
    if (![s.etd,s.eta,s.departed,s.arrived,s.delivered].every(validDate)) return prefix + 'Check shipment dates.';
    if (s.etd && s.eta && s.eta < s.etd) return prefix + 'Expected arrival cannot precede departure.';
    if ([s.departed,s.arrived,s.delivered].some(date => date > today)) return prefix + 'Actual dates cannot be in the future.';
    if (s.arrived && (!s.departed || s.arrived < s.departed)) return prefix + 'Record departure before arrival.';
    if (s.delivered && (!s.arrived || s.delivered < s.arrived)) return prefix + 'Record arrival before delivery.';
    if (s.departed && t.stage === 'Cancelled') return 'An order with dispatched goods cannot be cancelled.';
  }
  const { remaining } = orderSummary(t,total,today);
  if (remaining < 0) return 'Shipment quantities exceed the order quantity.';
  if (!partial && t.shipments.length && (t.shipments.length > 1 || remaining !== 0)) return 'Partial shipments are not allowed. Use one shipment for the full quantity.';
  return '';
}
