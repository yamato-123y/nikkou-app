import { AuthError, checked, cleanName, db, failure, getSettings, ownReport, requireRole, response, yardOwner } from '../../lib/server-auth';
export const dynamic='force-dynamic';
const parse=(v:any)=>typeof v==='string'?JSON.parse(v):v||{};
// 日報入力・前回コピー・原価サマリーで使用する項目だけを職長に返す。
const reportFields='date location manager reporter workers workerOvertimeHours workerHalfDay workerHolidayWorkHours jobTypes subcontractors leaseHeavy leaseAttach leaseOther ishikawaHeavy ishikawaAttach ishikawaOther ishikawaLeaseHeavy ishikawaLeaseAttach ishikawaLeaseOther ishikawaCustomMachines machines mokCustomMachines otherLeases ownMachines vehicles fuel regularPrice etcPrice parkingPrice unokeFuel unokeRegular otherExpenses otherItem otherPrice disposals scraps yardGeneralRequests yardReport workDescription costSnapshot'.split(' ');
const copyFields=(o:any,keys:string[])=>Object.fromEntries(keys.filter(k=>Object.prototype.hasOwnProperty.call(o,k)).map(k=>[k,o[k]]));
export async function GET(req:Request){
  try{
    const sess=await requireRole(req,['admin','viewer','reporter']);
    const rows=checked(await db().from('reports').select('*').order('id',{ascending:false}))||[];
    return response(rows.map(row=>{
      const data=parse(row.data);
      if(sess.role!=='reporter')return {...data,id:row.id,createdAt:row.created_at};
      const own=ownReport(data,sess.name);
      const filtered=copyFields(data,reportFields);
      if(own)Object.assign(filtered,copyFields(data,['officeMessage','adminReply','adminReplyAt','adminReplyReadAt','submittedBy']));
      return {...filtered,id:row.id,createdAt:row.created_at};
    }));
  }catch(e){return failure(e);}
}
export async function POST(req:Request){
  try{
    const sess=await requireRole(req,['admin','reporter']);
    const body=await req.json();
    if(!body||typeof body!=='object'||Array.isArray(body))throw new AuthError(400,'日報の内容を確認してください。');
    let data=body;
    if(sess.role==='reporter'){
      const settings=await getSettings();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date||''))||!cleanName(body.location))throw new AuthError(400,'日付・現場を確認してください。');
      const yard=yardOwner(settings,body.location);
      data={...copyFields(body,[...reportFields,'officeMessage']),reporter:yard||sess.name,submittedBy:sess.name,createdAt:new Date().toISOString()};
      if(yard){data.manager=yard;data.yardReport=true;}else data.yardReport=false;
    }
    checked(await db().from('reports').insert([{data}]));
    return response({success:true});
  }catch(e){return failure(e);}
}
export async function PUT(req:Request){
  try{
    const sess=await requireRole(req,['admin','reporter']);
    const body=await req.json();
    const id=body?.id;
    if(id===undefined||id===null||id==='')throw new AuthError(400,'日報が指定されていません。');
    const d=db();
    if(sess.role==='reporter'){
      if(body.action!=='ackReply')throw new AuthError(403,'日報の編集は管理者のみ可能です。');
      const row=checked(await d.from('reports').select('data').eq('id',id).maybeSingle());
      if(!row)throw new AuthError(404,'日報が見つかりません。');
      const old=parse(row.data);
      if(!ownReport(old,sess.name)||!old.adminReply)throw new AuthError(403,'この返信を確認することはできません。');
      if(old.adminReplyReadAt)return response({success:true});
      const next={...old,adminReplyReadAt:new Date().toISOString()};
      const out=checked(await d.from('reports').update({data:next}).eq('id',id).eq('data',typeof row.data==='string'?row.data:JSON.stringify(row.data)).select('id'));
      if(!out?.length)throw new AuthError(409,'日報が更新されました。再読み込みしてください。');
      return response({success:true});
    }
    const {id:_,createdAt,...data}=body;
    checked(await d.from('reports').update({data}).eq('id',id));
    return response({success:true});
  }catch(e){return failure(e);}
}
export async function DELETE(req:Request){
  try{
    await requireRole(req,['admin']);
    const {id}=await req.json();
    if(id===undefined||id===null||id==='')throw new AuthError(400,'日報が指定されていません。');
    checked(await db().from('reports').delete().eq('id',id));
    return response({success:true});
  }catch(e){return failure(e);}
}
