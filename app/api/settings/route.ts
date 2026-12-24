import { AuthError, checked, cleanName, db, digest, failure, getSettings, requireRole, response, todayJst } from '../../lib/server-auth';
export const dynamic='force-dynamic';
const DAILY_KEYS='companyCalendars companyMachines costOverrides customExtraExpenses customSubcontractors dailyAnnouncements disposalLocations disposalOverrides fuelUnitPrices ishikawaAttach ishikawaHeavy ishikawaLeaseVendors ishikawaOther jobTypes leaseAttach leaseHeavy leaseOther leaseVendors leases locations managers masterAnnouncements scrapLocations subcontractorDetailOverrides subcontractors vehicles workers'.split(' ');
const NOTICE_KEYS=['dailyAnnouncements','masterAnnouncements'] as const;
const list=(v:any):any[]=>Array.isArray(v)?v:[];
const target=(n:any,name:string)=>n?.audience!=='selected'||list(n.targetReporters).map(cleanName).includes(cleanName(name));
const started=(n:any,today:string)=>!n?.startDate||String(n.startDate)<=today;
const active=(n:any,today:string)=>started(n,today)&&(!n?.endDate||String(n.endDate)>=today);
const acks=(n:any)=>list(n?.acknowledgements).filter(a=>cleanName(a?.reporter));
const hasAck=(n:any,name:string)=>acks(n).some(a=>cleanName(a.reporter)===cleanName(name));
function reporterNotices(settings:any,name:string){
  const today=todayJst();
  return NOTICE_KEYS.flatMap(key=>list(settings[key]).filter(n=>n?.id&&target(n,name)&&started(n,today)).map(n=>({
    id:String(n.id),kind:key==='masterAnnouncements'?'master':'manual',
    title:String(n.title||'お知らせ'),message:String(n.message||'').replace(/マスタに追加しました/g,'項目に追加しました'),
    category:String(n.category||''),important:n.priority==='important',createdAt:String(n.createdAt||''),
    startDate:String(n.startDate||''),endDate:String(n.endDate||''),active:active(n,today),read:hasAck(n,name)
  }))).sort((a,b)=>Number(b.important)-Number(a.important)||b.createdAt.localeCompare(a.createdAt));
}
function visibleToReporter(settings:any,name:string){
  const subset=Object.fromEntries(DAILY_KEYS.filter(k=>Object.prototype.hasOwnProperty.call(settings,k)).map(k=>[k,settings[k]]));
  if(Array.isArray(subset.workers)) subset.workers=subset.workers.map((w:any)=>typeof w==='string'?w:Object.fromEntries(['name','price','shiftHours','calendarType','retirementDate','hireDate'].filter(k=>Object.prototype.hasOwnProperty.call(w||{},k)).map(k=>[k,w[k]])));
  // 旧画面との互換性を維持しつつ、他人の確認状況・個別通知・公開前の情報を返さない。
  for(const key of NOTICE_KEYS)if(Array.isArray(subset[key]))subset[key]=subset[key].filter((n:any)=>target(n,name)&&started(n,todayJst())).map((n:any)=>{
    const {targetReporters,...safe}=n;
    return {...safe,acknowledgements:acks(n).filter(a=>cleanName(a.reporter)===cleanName(name))};
  });
  return subset;
}
// 既存の settings テーブルに確認記録専用のキーを作る。
// app_settings 本体と分離し、管理者がマスタ保存しても既読が消えないようにする。
const RECEIPT_PREFIX='notice_receipt_v1:';
const receiptPrefix=(name:string)=>RECEIPT_PREFIX+digest(cleanName(name))+':';
const receiptKey=(name:string,kind:string,id:string)=>receiptPrefix(name)+digest(kind+':'+id);
async function mergeReceipts(settings:any,name?:string){
  const prefix=name===undefined?RECEIPT_PREFIX:receiptPrefix(name);
  const index=new Map<string,Map<string,any>>();
  for(const key of NOTICE_KEYS){
    const kind=key==='masterAnnouncements'?'master':'manual';
    for(const n of list(settings[key])){
      if(!n?.id)continue;
      index.set(kind+':'+String(n.id),new Map(acks(n).map(a=>[cleanName(a.reporter),a])));
    }
  }
  if(!index.size)return settings;
  const d=db();
  let cursor='';
  while(true){
    let query=d.from('settings').select('key,value').like('key',prefix+'%').order('key',{ascending:true}).limit(500);
    if(cursor)query=query.gt('key',cursor);
    const rows=checked(await query)||[];
    for(const row of rows){
      let v:any;try{v=typeof row.value==='string'?JSON.parse(row.value):row.value;}catch{continue;}
      if(!v||!v.id||!cleanName(v.reporter)||(name!==undefined&&cleanName(v.reporter)!==cleanName(name)))continue;
      if(row.key!==receiptKey(v.reporter,v.kind,v.id))continue;
      const entry=index.get(v.kind+':'+v.id);
      if(entry&&!entry.has(cleanName(v.reporter)))entry.set(cleanName(v.reporter),{reporter:v.reporter,acknowledgedAt:v.acknowledgedAt});
    }
    if(rows.length<500)break;
    cursor=String(rows[rows.length-1].key);
  }
  const next={...settings};
  for(const key of NOTICE_KEYS){
    if(!Array.isArray(settings[key]))continue;
    const kind=key==='masterAnnouncements'?'master':'manual';
    next[key]=settings[key].map((n:any)=>n?.id?{...n,acknowledgements:[...(index.get(kind+':'+String(n.id))?.values()||[])]}:n);
  }
  return next;
}
export async function GET(req:Request){
  try{
    const noticeView=new URL(req.url).searchParams.get('view')==='announcements';
    const session=await requireRole(req,noticeView?['reporter']:['admin','viewer','reporter']);
    const raw=await getSettings();
    const settings=session.role==='reporter'?await mergeReceipts(raw,session.name):session.role==='admin'?await mergeReceipts(raw):raw;
    if(noticeView)return response({notices:reporterNotices(settings,session.name)});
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
      if(body.kind!==undefined&&body.kind!=='manual'&&body.kind!=='master')throw new AuthError(400,'お知らせの種類が不正です。');
      const id=typeof body.announcementId==='string'?body.announcementId.trim():'';
      if(!id)throw new AuthError(400,'お知らせを選択してください。');
      const kind=body.kind==='master'?'master':'manual';
      const items=list(current[kind==='master'?'masterAnnouncements':'dailyAnnouncements']);
      const item=items.find(n=>String(n?.id||'')===id);
      if(!item||!target(item,session.name)||!started(item,todayJst()))throw new AuthError(403,'対象のお知らせがありません。');
      if(hasAck(item,session.name))return response({success:true});
      // 同じ職長・通知の確認は一意。複数端末からの連打でも既存の確認日時を保持。
      checked(await d.from('settings').upsert({key:receiptKey(session.name,kind,id),value:{kind,id,reporter:session.name,acknowledgedAt:new Date().toISOString()}},{onConflict:'key',ignoreDuplicates:true}));
      return response({success:true});
    }else if(session.role==='viewer'){
      const keys=Object.keys(body);
      if(!keys.length||keys.some(k=>!['yamatoEstimates','constructionSchedules'].includes(k)))throw new AuthError(403,'この設定の変更は管理者のみ可能です。');
      next={...current,...body};
    }else next={...current,...body};
    if(session.role==='admin'){
      // 古い確認記録は従来の app_settings 内にもあるため、同じ通知IDの記録を維持する。
      for(const key of NOTICE_KEYS){
        if(!Array.isArray(next[key]))continue;
        const prior=new Map(list(current[key]).filter(n=>n?.id).map(n=>[String(n.id),n]));
        next[key]=next[key].map((n:any)=>{
          if(!n?.id)return n;
          const old=prior.get(String(n.id));
          if(!old)return n;
          const merged=new Map<string,any>();
          for(const ack of [...acks(n),...acks(old)])merged.set(cleanName(ack.reporter),ack);
          return {...n,acknowledgements:[...merged.values()]};
        });
      }
      checked(await d.from('settings').upsert({key:'app_settings',value:next},{onConflict:'key'}));
    }else{
      const result=checked(await d.from('settings').update({value:next}).eq('key','app_settings').eq('value',typeof row.value==='string'?row.value:JSON.stringify(row.value)).select('key'));
      if(!result?.length)throw new AuthError(409,'別の変更がありました。再度操作してください。');
    }
    return response({success:true});
  }catch(e){return failure(e);}
}
