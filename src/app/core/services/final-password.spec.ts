import {describe,expect,it} from 'vitest';
import {createPassword,verifyPassword,validatePasswordRecord} from './final-password';

describe('Final edit password',()=>{
  it('uses independent salts and verifies the exact password',async()=>{
    const value='test phrase 405';
    const first=await createPassword(value);
    expect(await createPassword(value)).not.toEqual(first);
    expect(JSON.stringify(first)).not.toContain(value);
    await expect(verifyPassword(first,value)).resolves.toBeUndefined();
    await expect(verifyPassword(first,value+' ')).rejects.toThrow('Incorrect password');
  });
  it('rejects empty passwords and malformed records',async()=>{
    await expect(createPassword('            ')).rejects.toThrow();
    expect(()=>validatePasswordRecord(null)).toThrow();
    expect(()=>validatePasswordRecord({version:1,salt:'',hash:''})).toThrow();
  });
});
