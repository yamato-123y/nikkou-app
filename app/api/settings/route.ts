import { AuthError, checked, db, failure, getSettings, requireRole, response } from '../../lib/server-auth';
export const dynamic='force-dynamic';
// 原価サマリー、日報の単価スナップショット、マスタ・お知らせに必要な既存キー。
const DAILY_KEYS='companyCalendars companyMachines costOverrides customExtraExpenses customSubcontractors dailyAnnouncements disposalLocations disposalOverrides fuelUnitPrices ishikawaAttach ishikawaHeavy ishikawaLeaseVendors ishikawaOther jobTypes leaseAttach leaseHeavy leaseOther leaseVendors leases locations managers masterAnnouncements scrapLocations subcontractorDetailOverrides subcontractors vehicles workers'.split(' ');
function visibleToReporter(settings:any,name:string){
  const subset=Object.fromEntries(DAILY_KEYS.filter(k=>Object.prototype.hasOwnProperty.call(settings,k)).map(k=>[k,settings[k]]));
  if(Array.isArray(subset.workers)) subset.workers=subset.workers.map((w:any)=>typeof w==='string'?w:Object.fromEntries(['name','price','shiftHours','calendarType','retirementDate','hireDate'].filter(k=>Object.prototype.hasOwnProperty.call(w||{},k)).map(k=>[k,w[k]])));
  if(Array.isArray(subset.dailyAnnouncements)) subset.dailyAnnouncements=subset.dailyAnnouncements.filter((n:any)=>n?.audience!=='selected'||!Array.isArray(n.targetReporters)||!n.targetReporters.length||n.targetReporters.includes(name));
  return subset;
}
export async function GET(req:Request){
  try{
    const session=await requireRole(req,['admin','viewer','reporter']);
    const settings=await getSettings();
    return response(session.role==='reporter'?visibleToReporter(settings,session.name):settings);
  }catch(e){return failure(e);}
}
export async function POST(req:Request){
  try{
    const session=await requireRole(req,['admin','viewer','reporter']);
    const body=await req.json();
    if(!body||typeof body!=='object'||Array.isArray(body))throw new AuthError(400,'設定が不正です。');
    const d=db();
    const row=checked(await d.from('settings').select('value').eq('key','app_settings').maybeSingle());
    if(!row)throw new AuthError(409,'設定が見つかりません。管理者に確認してください。');
    const current=typeof row.value==='string'?JSON.parse(row.value):row.value||{};
    let next:any;
    if(session.role==='reporter'){
      if(body.action!=='ackAnnouncement')throw new AuthError(403,'設定の変更は管理者のみ可能です。');
      const list=Array.isArray(current.dailyAnnouncements)?current.dailyAnnouncements:[];
      const item=list.find((n:any)=>String(n?.id||'')===String(body.announcementId||''));
      if(!item||(item.audience==='selected'&&Array.isArray(item.targetReporters)&&item.targetReporters.length&&!item.targetReporters.includes(session.name)))throw new AuthError(403,'対象のお知らせがありません。');
      const acks=Array.isArray(item.acknowledgements)?item.acknowledgements:[];
      if(acks.some((x:any)=>x?.reporter===session.name))return response({success:true});
      next={...current,dailyAnnouncements:list.map((n:any)=>n===item?{...n,acknowledgements:[...acks,{reporter:session.name,acknowledgedAt:new Date().toISOString()}]}:n)};
    } else if(session.role==='viewer'){
      // 既存の社長モードPCの見積書と工程表編集だけを明示的に維持する。
      const keys=Object.keys(body);
      if(!keys.length||keys.some(k=>!['yamatoEstimates','constructionSchedules'].includes(k)))throw new AuthError(403,'この設定の変更は管理者のみ可能です。');
      next={...current,...body};
    } else next={...current,...body};
    if(session.role==='admin'){
      checked(await d.from('settings').upsert({key:'app_settings',value:next},{onConflict:'key'}));
    }else{
      // 職長の既読・社長の限定変更が同時に別データを消さないよう比較更新。
      const result=checked(await d.from('settings').update({value:next}).eq('key','app_settings').eq('value',typeof row.value==='string'?row.value:JSON.stringify(row.value)).select('key'));
      if(!result?.length)throw new AuthError(409,'別の変更がありました。再度操作してください。');
    }
    return response({success:true});
  }catch(e){return failure(e);}
}
