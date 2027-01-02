export interface PasswordRecord {version:1; salt:string; hash:string}

export function validatePasswordRecord(value:unknown):asserts value is PasswordRecord {
  const record=value as Partial<PasswordRecord>|null;
  if(record?.version!==1 || typeof record.salt!=='string' || !/^[a-f0-9]{32}$/.test(record.salt) ||
     typeof record.hash!=='string' || !/^[a-f0-9]{64}$/.test(record.hash)){
    throw new Error('Invalid final edit password data. Check the linked file.');
  }
}

function hex(bytes:Uint8Array){
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}

async function derive(password:string,salt:string){
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({
    name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations:600000
  },key,256);
  return hex(new Uint8Array(bits));
}

export async function createPassword(password:string):Promise<PasswordRecord>{
  if(password.trim().length<12)throw new Error('Use at least 12 characters for your new password.');
  const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
  return {version:1,salt,hash:await derive(password,salt)};
}

export async function verifyPassword(record:PasswordRecord,password:string){
  validatePasswordRecord(record);
  const actual=await derive(password,record.salt);
  let difference=0;
  for(let i=0;i<actual.length;i++)difference|=actual.charCodeAt(i)^record.hash.charCodeAt(i);
  if(difference)throw new Error('Incorrect password. Try again.');
}
