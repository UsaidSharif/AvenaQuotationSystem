import { describe, expect, it } from 'vitest';
import { emptyShipment, orderSummary, trackingError, Shipment, Tracking } from './order-tracking';

const day = '2026-12-29';
const shipment: Shipment = { ...emptyShipment('first', 15), eta: '2026-12-28', departed: '2026-12-20' };
const tracking: Tracking = { stage: 'Ready', notes: '', due: '', shipments: [shipment], history: [] };

describe('Order tracking', () => {
  it('tracks missed targets and excludes cancelled plans from overdue orders', () => {
    const plan = {...tracking,shipments:[emptyShipment('plan',25)],due:'2026-12-28'};
    expect(orderSummary(plan,25,day).late).toBe(true);
    expect(orderSummary({...plan,stage:'Cancelled'},25,day)).toMatchObject({closed:true,late:false});
    expect(trackingError({...tracking,stage:'Cancelled'},25,true,day)).toMatch(/cancelled/);
  });
  it('rejects duplicate shipments, corrupted history and partial loads on full orders', () => {
    expect(trackingError({...tracking,shipments:[shipment,shipment]},30,true,day)).toMatch(/duplicate/);
    expect(trackingError({...tracking,history:[{at:'bad',text:'bad'}]},25,true,day)).toMatch(/history/);
    expect(trackingError(tracking,25,false,day)).toMatch(/partial/i);
  });
  it('keeps old order references open until shipments are entered', () => {
    expect(orderSummary(undefined,25,day)).toMatchObject({status:'Confirmed', remaining:25, delivered:0});
  });
  it('flags missed arrival, then clears it on arrival without assuming delivery', () => {
    expect(orderSummary(tracking,25,day)).toMatchObject({status:'In transit', remaining:10, late:true});
    const arrived = {...shipment, arrived:day};
    expect(orderSummary({...tracking,shipments:[arrived]},25,day)).toMatchObject({status:'Arrived', late:false, delivered:0});
  });
  it('only closes the order after every tonne is delivered', () => {
    const first = {...shipment,arrived:day,delivered:day};
    expect(orderSummary({...tracking,shipments:[first]},25,day).status).toBe('Part delivered');
    const second = {...first,id:'two',quantity:10};
    expect(orderSummary({...tracking,shipments:[first,second]},25,day).status).toBe('Delivered');
    expect(trackingError({...tracking,shipments:[first,second]},25,true,day)).toBe('');
    expect(trackingError({...tracking,shipments:[first,second]},25,false,day)).toMatch(/partial/i);
  });
  it('rejects excess tonnage, invalid dates and delivery without departure', () => {
    expect(trackingError(tracking,10,true,day)).toMatch(/exceed/i);
    for (const patch of [{etd:'2026-12-30'},{departed:'',delivered:day},{arrived:'2026-12-01'},{departed:'2027-01-01'},{eta:'2026-02-31'},{quantity:0}]) {
      expect(trackingError({...tracking,shipments:[{...shipment,...patch}]},25,true,day)).toBeTruthy();
    }
  });
});
