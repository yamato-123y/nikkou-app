import 'server-only';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export type Role = 'admin' | 'viewer' | 'reporter';
export const REPORTER_NAMES = ['岩橋','寺岡','塩澤','徳本','吉田','湯浅','島村','鳥羽','嶋田'];
export const ACCOUNT_TABLE = 'yamato_login_accounts';
export const SESSION_TABLE = 'yamato_login_sessions';
export const EVENT_TABLE = 'yamato_login_events';
export const HOURS: Record<Role, number> = { admin: 8, viewer: 24, reporter: 720 };
export const cleanName = (v: unknown) => typeof v === 'string' ? v.trim() : '';
export class AuthError extends Error { constructor(public status: number, message: string) { super(message); } }
export function db() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Database configuration missing');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
export function checked<T>(result: {data: T; error: any}): T {
  if (result.error) throw new Error('Database operation failed');
  return result.data;
}
export const response = (data: any, status = 200) => NextResponse.json(data, {status, headers:{'Cache-Control':'private, no-store, max-age=0'}});
export function failure(error: unknown) {
  if (error instanceof AuthError) return response({error:error.message,success:false}, error.status);
  console.error('Authentication/protected operation failed', error instanceof Error ? error.message : 'unknown');
  return response({error:'処理に失敗しました。管理者に連絡してください。',success:false},500);
}
export const accountId = (role: Role, reporter = '') => role === 'reporter' ? 'reporter:' + reporter : role;
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export const newRevision = () => randomUUID();
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve,reject) =>
  scrypt(password, salt, 64, {N:32768,r:8,p:3,maxmem:64*1024*1024}, (err,key)=>err?reject(err):resolve(key as Buffer)));
export const passwordMinLength = (role: Role) => role === 'viewer' ? 8 : 12;
export const validPassword = (v: unknown, role: Role): v is string => typeof v==='string' && v.length>=passwordMinLength(role) && v.length<=128 && v.trim()===v;
export async function passwordHash(password: string, role: Role) {
  if (!validPassword(password, role)) throw new AuthError(400,`パスワードは${passwordMinLength(role)}文字以上128文字以下（前後空白なし）にしてください。`);
  const salt = randomBytes(24).toString('hex');
  return salt + ':' + (await derive(password,salt)).toString('hex');
}
export async function verifyPassword(password: string, hash: string | null) {
  const parts = String(hash||'').split(':');
  const valid = /^[0-9a-f]{48}$/.test(parts[0]||'') && /^[0-9a-f]{128}$/.test(parts[1]||'');
  const key = await derive(password,valid?parts[0]:'000000000000000000000000000000000000000000000000');
  return valid && timingSafeEqual(key,Buffer.from(parts[1],'hex'));
}
export function checkOrigin(req: Request) {
  if (['GET','HEAD','OPTIONS'].includes(req.method)) return;
  const origin = req.headers.get('origin');
  if (req.headers.get('sec-fetch-site') === 'cross-site') throw new AuthError(403,'外部サイトからの操作は許可されていません。');
  // Cookie を使う書き込みは同一オリジンのブラウザからだけ許可する。
  if (!origin) throw new AuthError(403,'操作元を確認できません。');
  let host = '';
  try { host = new URL(origin).host; } catch {}
  const allowed = req.headers.get('host') || new URL(req.url).host;
  if (!host || host!==allowed) throw new AuthError(403,'外部サイトからの操作は許可されていません。');
}
export function cookieName(mode: 'staff'|'reporter') {return mode==='staff'?'yamato_staff_session':'yamato_reporter_session';}
export function cookieToken(req: Request,mode: 'staff'|'reporter') {
  const raw=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName(mode)+'='))?.split('=')[1]||'';
  return /^[A-Za-z0-9_-]{43}$/.test(raw)?raw:'';
}
export function setSessionCookie(res: NextResponse,mode:'staff'|'reporter',token:string,seconds:number) {
  res.cookies.set(cookieName(mode),token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:seconds});
}
export async function getAccount(id: string) { return checked(await db().from(ACCOUNT_TABLE).select('*').eq('id',id).maybeSingle()); }
export async function getSettings() {
  const row=checked(await db().from('settings').select('value').eq('key','app_settings').maybeSingle());
  if(!row) throw new Error('Settings missing');
  return typeof row.value==='string'?JSON.parse(row.value):row.value||{};
}
export const todayJst=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date());
export function retired(settings:any,name:string) {
  const candidates=(Array.isArray(settings?.workers)?settings.workers:[]).filter((w:any)=>cleanName(w?.name||w)===name);
  return candidates.length>1||candidates.some((w:any)=>/^\d{4}-\d{2}-\d{2}$/.test(String(w?.retirementDate||''))&&String(w.retirementDate)<todayJst());
}
export function yardOwner(settings:any,location:unknown) {
  const loc=(Array.isArray(settings?.locations)?settings.locations:[]).find((v:any)=>(typeof v==='string'?v:v?.name)===location);
  return location==='置場'||loc?.locationType==='yard' ? (cleanName(loc?.yardManager)||'湯浅') : '';
}
export async function currentSession(req:Request,mode:'staff'|'reporter') {
  const token=cookieToken(req,mode);
  if(!token) return null;
  const row=checked(await db().from(SESSION_TABLE).select('id,account_id,revision,expires_at,revoked_at').eq('token_hash',digest(token)).maybeSingle());
  if(!row||row.revoked_at||Date.parse(row.expires_at)<=Date.now())return null;
  const acc=await getAccount(row.account_id);
  if(!acc||!acc.enabled||acc.revision!==row.revision||(mode==='reporter')!==(acc.role==='reporter'))return null;
  if(acc.role==='reporter'&&retired(await getSettings(),acc.display_name))return null;
  return {id:row.id,accountId:acc.id,role:acc.role as Role,name:acc.display_name,expiresAt:row.expires_at};
}
export async function requireRole(req:Request,roles:Role[]) {
  checkOrigin(req);
  const mode=roles.includes('reporter')&&(roles.length===1||req.headers.get('x-yamato-mode')==='reporter')?'reporter':'staff';
  const session=await currentSession(req,mode);
  if(!session)throw new AuthError(401,'ログインし直してください。');
  if(!roles.includes(session.role))throw new AuthError(403,'この操作は許可されていません。');
  return session;
}
export async function event(actor:string,action:string,target:string,detail='') {
  checked(await db().from(EVENT_TABLE).insert({actor,action,target,detail:detail.slice(0,250)}));
}
export async function revokeSession(req:Request,mode:'staff'|'reporter') {
  const token=cookieToken(req,mode);
  if(token) checked(await db().from(SESSION_TABLE).update({revoked_at:new Date().toISOString()}).eq('token_hash',digest(token)));
}
export const ownReport=(report:any,name:string)=>cleanName(report?.submittedBy||report?.reporter||report?.manager)===name;
