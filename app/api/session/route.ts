import { ACCOUNT_TABLE, SESSION_TABLE, HOURS, REPORTER_NAMES, accountId, AuthError, checked, checkOrigin, cleanName, cookieName, currentSession, db, digest, event, failure, getAccount, getSettings, newToken, passwordHash, response, retired, revokeSession, setSessionCookie, validPassword, verifyPassword, type Role } from '../../lib/server-auth';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(req:Request) {
  try {
    const params=new URL(req.url).searchParams;
    const mode=params.get('mode')==='reporter'?'reporter':'staff';
    if(mode==='reporter'&&params.get('choices')==='1'){
      // 利用者が承認したログイン用選択肢。利用可能な報告者名のみ返す。
      const [rows,settings]=await Promise.all([
        db().from(ACCOUNT_TABLE).select('display_name').eq('role','reporter').eq('enabled',true),
        getSettings()
      ]);
      const names=Array.from(new Set((checked(rows)||[]).map(row=>cleanName(row.display_name)).filter(name=>name&&!retired(settings,name))));
      const order=(name:string)=>{const index=REPORTER_NAMES.indexOf(name);return index<0?REPORTER_NAMES.length:index;};
      names.sort((a,b)=>order(a)-order(b)||a.localeCompare(b,'ja'));
      return response({reporters:names});
    }
    const sess=await currentSession(req,mode);
    return response({session:sess?{role:sess.role,name:sess.name,expiresAt:sess.expiresAt}:null});
  } catch(e){return failure(e);}
}
export async function POST(req:Request) {
  try{
    checkOrigin(req);
    const body=await req.json();
    if(body?.action==='logout'){
      const mode=body.mode==='reporter'?'reporter':'staff';
      await revokeSession(req,mode);
      const res=response({success:true});setSessionCookie(res,mode,'',0);return res;
    }
    const role=body?.role as Role;
    if(!['admin','viewer','reporter'].includes(role)||!validPassword(body?.password,role))throw new AuthError(401,'ログイン情報を確認してください。');
    const name=role==='reporter'?cleanName(body.name):role;
    if(!name||name.length>80)throw new AuthError(401,'ログイン情報を確認してください。');
    const id=accountId(role,name);
    const d=db();
    // DB内の原子的な回数制限。存在しないユーザーでも同じ制限を通す。
    for(const key of ['global', 'account:'+digest(id)]){
      const ok=checked(await d.rpc('yamato_take_login_attempt',{attempt_key:key,max_attempts:key==='global'?120:10}));
      if(ok!==true)throw new AuthError(429,'ログイン試行回数が多すぎます。15分ほど置いて再度お試しください。');
    }
    let account=await getAccount(id);
    // 管理者初回だけRenderの新しい初期パスワードから登録する。既存アカウントには適用しない。
    if(role==='admin'&&!account){
      const bootstrap=process.env.YAMATO_BOOTSTRAP_ADMIN_PASSWORD||'';
      if(validPassword(bootstrap,'admin')&&body.password===bootstrap){
        const hash=await passwordHash(bootstrap,'admin');
        const result=await d.from(ACCOUNT_TABLE).insert({id,role:'admin',display_name:'管理者',password_hash:hash,enabled:true});
        if(result.error&&result.error.code!=='23505')throw new Error('Bootstrap failed');
        account=await getAccount(id);
      }
    }
    const matches=await verifyPassword(body.password,account?.password_hash||null);
    if(!matches||!account?.enabled||account.role!==role||(role==='reporter'&&retired(await getSettings(),name))){
      await event(id,'login_failed',id);
      throw new AuthError(401,'ログイン情報を確認してください。');
    }
    const mode=role==='reporter'?'reporter':'staff';
    const seconds=HOURS[role]*3600;
    const expiresAt=new Date(Date.now()+seconds*1000).toISOString();
    const token=newToken();
    await revokeSession(req,mode);
    checked(await d.from(ACCOUNT_TABLE).update({last_login_at:new Date().toISOString()}).eq('id',id).eq('revision',account.revision));
    checked(await d.from(SESSION_TABLE).insert({account_id:id,revision:account.revision,token_hash:digest(token),expires_at:expiresAt,device:(req.headers.get('user-agent')||'不明').slice(0,300)}));
    await event(id,'login_success',id);
    const res=response({success:true,role,name:account.display_name,expiresAt});
    setSessionCookie(res,mode,token,seconds);return res;
  }catch(e){return failure(e);}
}
