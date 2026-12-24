import { AuthError, SESSION_TABLE, checked, cleanName, db, failure, getAccount, requireRole, response } from '../../lib/server-auth';
export const dynamic='force-dynamic';
const fields='date location manager reporter submittedBy workers workerOvertimeHours workerHalfDay workerHolidayWorkHours jobTypes subcontractors leaseHeavy leaseAttach leaseOther ishikawaHeavy ishikawaAttach ishikawaOther ishikawaLeaseHeavy ishikawaLeaseAttach ishikawaLeaseOther ishikawaCustomMachines machines mokCustomMachines otherLeases ownMachines vehicles fuel regularPrice etcPrice parkingPrice unokeFuel unokeRegular otherExpenses otherItem otherPrice disposals scraps yardGeneralRequests yardReport workDescription officeMessage adminReply adminReplyAt'.split(' ');
function parse(v:any){try{return typeof v==='string'?JSON.parse(v):v||{};}catch{return {};}}
export async function GET(req:Request){
  try{
    const sess=await requireRole(req,['reporter']);
    const params=new URL(req.url).searchParams;
    const d=db();
    if(params.get('view')==='devices'){
      const account=await getAccount(sess.accountId);
      if(!account?.enabled)throw new AuthError(401,'ログインし直してください。');
      const rows=checked(await d.from(SESSION_TABLE).select('id,device,created_at,expires_at').eq('account_id',sess.accountId).eq('revision',account.revision).is('revoked_at',null).gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(1000))||[];
      return response({devices:rows.map(r=>({device:r.device,current:r.id===sess.id,createdAt:r.created_at,expiresAt:r.expires_at}))});
    }
    const date=params.get('date')||'',site=(params.get('site')||'').trim().slice(0,150);
    if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new AuthError(400,'日付を確認してください。');
    let cursor=params.get('cursor')||'';
    if(cursor&&!/^[a-zA-Z0-9-]{1,80}$/.test(cursor))throw new AuthError(400,'再読み込みしてください。');
    const limit=params.get('view')==='recent'?3:20;
    const reports:any[]=[];
    // ID順のカーソルで走査。JSON/文字列の旧データ両方に対応し、他人の日報は返さない。
    // 旧日報の送信者が不明な場合は記録された報告者名のみを使用（現場責任者では判定しない）。
    const batchSize=200;
    let nextCursor:string|null=null;
    for(let page=0;page<25;page++){
      let query=d.from('reports').select('id,data,created_at').order('id',{ascending:false}).limit(batchSize);
      if(cursor)query=query.lt('id',cursor);
      const rows=checked(await query)||[];
      if(!rows.length){nextCursor=null;break;}
      for(let i=0;i<rows.length;i++){
        const row=rows[i],data=parse(row.data);
        cursor=String(row.id);
        if(cleanName(data.submittedBy||data.reporter)===sess.name&&(!date||String(data.date)===date)&&(!site||String(data.location||'').includes(site))){
          const entry=Object.fromEntries(fields.filter(k=>Object.prototype.hasOwnProperty.call(data,k)).map(k=>[k,data[k]]));
          reports.push({...entry,id:row.id,createdAt:row.created_at,legacy:!cleanName(data.submittedBy)});
        }
        if(reports.length>=limit)return response({reports,nextCursor:i<rows.length-1||rows.length===batchSize?cursor:null});
      }
      if(rows.length<batchSize){nextCursor=null;break;}
      nextCursor=cursor;
    }
    return response({reports,nextCursor});
  }catch(e){return failure(e);}
}
