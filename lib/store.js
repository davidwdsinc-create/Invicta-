import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const now = () => new Date().toISOString();
export const id = () => crypto.randomUUID();
export function hashCode(code) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(code), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
export function verifyCode(code, stored) {
  if (!code || !stored) return false;
  const [, salt, expected] = String(stored).split('$');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(String(code), salt, 64);
  const exp = Buffer.from(expected, 'hex');
  return actual.length === exp.length && crypto.timingSafeEqual(actual, exp);
}
export const newCode = (prefix='INV') => `${prefix}-${crypto.randomBytes(18).toString('base64url')}`;

class JsonStore {
  constructor(file) { this.file=file; this.data=null; this.chain=Promise.resolve(); }
  async load() {
    if (this.data) return this.data;
    try { this.data=JSON.parse(await fs.readFile(this.file,'utf8')); }
    catch { this.data={principals:[],leads:[],queue:[],activity:[],commands:[]}; await this.save(); }
    return this.data;
  }
  async save() { await fs.mkdir(path.dirname(this.file),{recursive:true}); const tmp=this.file+'.tmp'; await fs.writeFile(tmp,JSON.stringify(this.data,null,2)); await fs.rename(tmp,this.file); }
  async tx(fn) { const run=async()=>{const d=await this.load(); const r=await fn(d); await this.save(); return r;}; this.chain=this.chain.then(run,run); return this.chain; }
  async read(fn) { return fn(await this.load()); }
}

class PgStore {
  constructor(url) { this.url=url; this.pool=null; this.ready=null; }
  async db() {
    if (!this.pool) { const {default:pg}=await import('pg'); this.pool=new pg.Pool({connectionString:this.url,ssl:this.url.includes('localhost')?false:{rejectUnauthorized:false}}); }
    if (!this.ready) this.ready=(async()=>{ await this.pool.query(`CREATE TABLE IF NOT EXISTS invicta_state (id int PRIMARY KEY, data jsonb NOT NULL)`); await this.pool.query(`INSERT INTO invicta_state(id,data) VALUES(1,'{"principals":[],"leads":[],"queue":[],"activity":[],"commands":[]}'::jsonb) ON CONFLICT(id) DO NOTHING`); })();
    await this.ready; return this.pool;
  }
  async tx(fn) { const pool=await this.db(); const client=await pool.connect(); try { await client.query('BEGIN'); const {rows}=await client.query('SELECT data FROM invicta_state WHERE id=1 FOR UPDATE'); const data=rows[0].data; const result=await fn(data); await client.query('UPDATE invicta_state SET data=$1 WHERE id=1',[JSON.stringify(data)]); await client.query('COMMIT'); return result; } catch(e){ await client.query('ROLLBACK'); throw e; } finally{client.release();} }
  async read(fn) { const pool=await this.db(); const {rows}=await pool.query('SELECT data FROM invicta_state WHERE id=1'); return fn(rows[0].data); }
}

let singleton;
export function getStore() {
  if (!singleton) singleton = process.env.DATABASE_URL ? new PgStore(process.env.DATABASE_URL) : new JsonStore(process.env.INVICTA_DATA_FILE || path.join(process.cwd(),'data','local.json'));
  return singleton;
}
export const storageKind = () => process.env.DATABASE_URL ? 'postgres' : 'local-file (somente teste local)';

export function publicPrincipal(p) {
  const last=p.lastHeartbeatAt?Date.parse(p.lastHeartbeatAt):0;
  return {id:p.id,name:p.name,role:p.role,active:p.active!==false,lastHeartbeatAt:p.lastHeartbeatAt||null,lastSnapshotAt:p.lastSnapshotAt||null,cvLoggedIn:!!p.cvLoggedIn,connected:Date.now()-last<3*60*1000,hasExtensionCode:!!p.extensionCodeHash};
}
export function addActivity(data,actor,text){data.activity.unshift({id:id(),actor,at:now(),text});data.activity=data.activity.slice(0,300);}
export { now };
