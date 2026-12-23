import { ACCOUNT_TABLE, SESSION_TABLE, EVENT_TABLE, accountId, AuthError, checked, cleanName, db, event, failure, getSettings, newRevision, passwordHash, requireRole, response, retired, REPORTER_NAMES } from '../../lib/server-auth';
export const dynamic='force-dynamic';
export async function GET(req:Request) {
  try {
    await requireRole(req,['admin']);
    const d=db();
    const [accounts,sessions,events,settings]=await Promise.all([
      d.from(ACCOUNT_TABLE).select('id,role,display_name,enabled,revision,created_at,last_login_at').order('role').order('display_name'),
      d.from(SESSION_TABLE).select('id,account_id,revision,device,created_at,expires_at').is('revoked_at',null).gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(500),
      d.from(EVENT_TABLE).select('actor,action,target,detail,created_at').order('created_at',{ascending:false}).limit(100),
      getSettings()
    ]);
    const a=checked(accounts)||[], s=checked(sessions)||[];
    const safeAccounts=a.map(x=>({id:x.id,role:x.role,display_name:x.display_name,enabled:x.enabled,retired:x.role==='reporter'&&retired(settings,x.display_name),
      sessions:s.filter(y=>y.account_id===x.id&&y.revision===x.revision).map(y=>({id:y.id,device:y.device,created_at:y.created_at,expires_at:y.expires_at})),
      lastLogin:x.last_login_at||null}));
    const used=new Set(a.map(x=>x.id));
    const candidates=Array.from(new Set([...REPORTER_NAMES,...(settings.workers||[]).map((w:any)=>cleanName(w?.name||w)).filter(Boolean)]))
      .filter(n=>!retired(settings,n)&&!used.has(accountId('reporter',n)));
    return response({accounts:safeAccounts,candidates,viewerExists:used.has('viewer'),events:checked(events)||[]});
  }catch(e){return failure(e);}
}
export async function POST(req:Request){
  try{
    const session=await requireRole(req,['admin']);
    const body=await req.json();
    const d=db();
    const action=String(body?.action||'');
    if(action==='create'){
      const role=body.role==='viewer'?'viewer':body.role==='reporter'?'reporter':null;
      if(!role)throw new AuthError(400,'登録できる区分ではありません。');
      const name=role==='viewer'?'社長':cleanName(body.name);
      if(!name||name.length>80)throw new AuthError(400,'報告者を選択してください。');
      if(role==='reporter'){
        const settings=await getSettings();
        const names=[...REPORTER_NAMES,...(settings.workers||[]).map((w:any)=>cleanName(w?.name||w))];
        if(!names.includes(name)||retired(settings,name))throw new AuthError(400,'在籍中の作業員マスタを確認してください。');
      }
      const id=accountId(role,name);
      const hash=await passwordHash(body.password,role);
      const result=await d.from(ACCOUNT_TABLE).insert({id,role,display_name:name,password_hash:hash,enabled:true});
      if(result.error?.code==='23505')throw new AuthError(409,'登録済みです。再設定してください。');
      checked(result);await event(session.accountId,'account_created',id);
      return response({success:true});
    }
    const id=cleanName(body.id);
    const account=checked(await d.from(ACCOUNT_TABLE).select('id,role,enabled,revision').eq('id',id).maybeSingle());
    if(!account)throw new AuthError(404,'対象アカウントが見つかりません。');
    if(action==='revokeDevice'){
      const result=await d.from(SESSION_TABLE).update({revoked_at:new Date().toISOString()}).eq('id',String(body.sessionId||'')).eq('account_id',id).select('id');
      if(!checked(result)?.length)throw new AuthError(404,'対象端末が見つかりません。');
    }else{
      let patch:any={revision:newRevision()};
      if(action==='resetPassword') patch.password_hash=await passwordHash(body.password,account.role);
      else if(action==='setEnabled'){
        if(id==='admin'||typeof body.enabled!=='boolean')throw new AuthError(400,'このアカウントの停止はできません。');
        patch.enabled=body.enabled;
      }else if(action!=='revokeAll')throw new AuthError(400,'未対応の操作です。');
      const rows=checked(await d.from(ACCOUNT_TABLE).update(patch).eq('id',id).eq('revision',account.revision).select('id'));
      if(!rows?.length)throw new AuthError(409,'別の管理者が更新しました。再読み込みしてください。');
    }
    await event(session.accountId,action,id);
    return response({success:true,relogin:id==='admin'&&action!=='setEnabled'});
  }catch(e){return failure(e);}
}
