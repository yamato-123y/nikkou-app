'use client';
import {useEffect,useRef,useState} from 'react';
import {readMiscExpenses,miscText} from '../lib/misc-expenses';

export type ReporterView='home'|'history'|'devices'|'daily'|'cost';
type Report=Record<string,any>&{id:string|number;legacy?:boolean};
type Device={device:string;current:boolean;createdAt:string;expiresAt:string};
const api='/api/reporter-home';
const button='w-full rounded-2xl border border-slate-200 bg-white px-4 py-4 text-left font-bold text-lg text-slate-900 shadow-sm active:bg-slate-100';
const dateTime=(v:any)=>v&&!Number.isNaN(Date.parse(v))?new Date(v).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'不明';
const asArray=(v:any):any[]=>Array.isArray(v)?v:[];
const money=(v:any)=>v!==''&&v!=null&&Number.isFinite(Number(v))?Number(v).toLocaleString('ja-JP')+'円':String(v||'');
const join=(xs:any[])=>xs.filter(x=>x!==undefined&&x!==null&&x!=='').join('　');
const items=(v:any)=>asArray(v).map(x=>typeof x==='string'?x:join([x?.name,x?.company,x?.count!=null?x.count+'点':'']));
function DetailSection({title,lines}:{title:string;lines:any[]}){
  const values=lines.filter(x=>x!==undefined&&x!==null&&String(x).trim()!=='');
  if(!values.length)return null;
  return <section className="rounded-xl border border-slate-200 p-4 space-y-2"><h3 className="font-bold text-base text-slate-600">{title}</h3>{values.map((v,i)=><p key={i} className="text-lg whitespace-pre-wrap break-words">{String(v)}</p>)}</section>;
}
function ReportDetail({report:r,onClose}:{report:Report;onClose:()=>void}){
  const workers=asArray(r.workers).map(x=>{const n=typeof x==='string'?x:String(x?.name||'');return join([n,r.workerHalfDay?.[n]?'半日':'',Number(r.workerOvertimeHours?.[n]||0)>0?'残業 '+r.workerOvertimeHours[n]+'時間':'',Number(r.workerHolidayWorkHours?.[n]||0)>0?'休日 '+r.workerHolidayWorkHours[n]+'時間':'']);});
  const dispatch=(v:any)=>asArray(v).map(x=>join([x.location,x.item,x.quantity!=null?String(x.quantity)+(x.unit||''):'',x.yardSourceLocation,x.yardSourceNote]));
  const fuelFields=[['燃料',r.fuel,'L'],['レギュラー',r.regularPrice,'円'],['宇野気軽油',r.unokeFuel,'L'],['宇野気レギュラー',r.unokeRegular,'L'],['ETC',r.etcPrice,'円'],['駐車場',r.parkingPrice,'円']].filter(([,v])=>v!==undefined&&v!==''&&Number(v)!==0).map(([n,v,u])=>n+'：'+(u==='円'?money(v):String(v)+u));
  return <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3" onClick={onClose}><article role="dialog" aria-modal="true" aria-label="送信日報詳細" className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-auto" onClick={e=>e.stopPropagation()}>
    <header className="sticky top-0 flex items-start justify-between gap-3 bg-white border-b p-4"><div><p className="text-sm text-slate-500">送信済み・閲覧専用</p><h2 className="text-xl font-bold break-words">{r.location||'現場未設定'}</h2><p className="text-base">{r.date||'日付不明'}</p></div><button type="button" onClick={onClose} className="rounded-xl border p-3 font-bold shrink-0">閉じる</button></header>
    <div className="space-y-3 p-4">
      <DetailSection title="基本情報" lines={[r.manager?'職長：'+r.manager:'',r.reporter?'報告者：'+r.reporter:'','送信日時：'+dateTime(r.createdAt),r.legacy?'旧日報は記録上の報告者名で表示しています。':'']}/>
      <DetailSection title="作業内容" lines={[r.workDescription]}/>
      <DetailSection title="作業員・勤怠" lines={workers}/>
      <DetailSection title="作業種別" lines={Object.entries(r.jobTypes||{}).filter(([,v])=>Number(v)>0).map(([k,v])=>k+'：'+v)}/>
      <DetailSection title="外注" lines={asArray(r.subcontractors).map(x=>join([x.company,x.task,x.count!=null?x.count+'人':'']))}/>
      <DetailSection title="リース" lines={[...items(r.leaseHeavy??r.machines),...items(r.leaseAttach),...items(r.leaseOther),...items(r.ishikawaLeaseHeavy??r.ishikawaHeavy),...items(r.ishikawaLeaseAttach??r.ishikawaAttach),...items(r.ishikawaLeaseOther??r.ishikawaOther),...items(r.ishikawaCustomMachines),...items(r.mokCustomMachines),...items(r.otherLeases)]}/>
      <DetailSection title="自社重機・車両" lines={[...items(r.ownMachines),...items(r.vehicles)]}/>
      <DetailSection title="燃料・交通費" lines={fuelFields}/>
      <DetailSection title="雑費" lines={readMiscExpenses(r).map(miscText)}/>
      <DetailSection title="処分" lines={dispatch(r.disposals)}/>
      <DetailSection title="スクラップ" lines={dispatch(r.scraps)}/>
      <DetailSection title="置場・一般依頼" lines={asArray(r.yardGeneralRequests).map(x=>join([x.requester,x.description,money(x.receivedAmount),x.note]))}/>
      <DetailSection title="事務所への伝言" lines={[r.officeMessage]}/>
      <DetailSection title="管理者からの返信" lines={[r.adminReply,r.adminReplyAt?dateTime(r.adminReplyAt):'']}/>
      <button type="button" className={button+' text-center'} onClick={onClose}>閉じる</button>
    </div>
  </article></div>;
}
function ReportRow({report:r,onClick}:{report:Report;onClick:()=>void}){
  return <button type="button" onClick={onClick} className="w-full text-left px-4 py-4 min-h-[80px] flex items-center gap-3 active:bg-slate-50"><div className="min-w-0 flex-1"><div className="font-bold text-lg">{r.date||'日付不明'}</div><div className="text-base break-words">{r.location||'現場未設定'}</div><div className="text-xs text-slate-500">送信：{dateTime(r.createdAt)}</div></div><span className="text-emerald-800 bg-emerald-50 px-2 py-1 rounded-lg text-sm font-bold shrink-0">送信済み</span><span className="text-xl text-slate-500">›</span></button>;
}
function browserName(agent:string){
  const os=/iPhone|iPad/.test(agent)?(/iPad/.test(agent)?'iPad':'iPhone'):/Android/.test(agent)?'Android':/Windows/.test(agent)?'Windows PC':/Macintosh/.test(agent)?'Mac':'端末不明';
  const browser=/Edg|EdgiOS|EdgA/.test(agent)?'Edge':/Chrome|CriOS/.test(agent)?'Chrome':/Firefox|FxiOS/.test(agent)?'Firefox':/Safari/.test(agent)?'Safari':'ブラウザ不明';
  return os+' ・ '+browser;
}
async function fetchHome(params:URLSearchParams,signal?:AbortSignal){
  const r=await fetch(api+'?'+params.toString(),{cache:'no-store',signal});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'取得できませんでした。');return data;
}
type Notice={id:string;kind:'manual'|'master';title:string;message:string;category:string;important:boolean;createdAt:string;startDate:string;endDate:string;active:boolean;read:boolean};
const noticeKey=(n:Notice)=>n.kind+':'+n.id;
async function noticeRequest(init:RequestInit={}){
  const r=await fetch('/api/settings?view=announcements',{...init,cache:'no-store',headers:{'x-yamato-mode':'reporter','Content-Type':'application/json'}});
  const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'お知らせを取得できませんでした。');return data;
}
function NoticePanel(){
  const [notices,setNotices]=useState<Notice[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[history,setHistory]=useState(false),[opened,setOpened]=useState(''),[saving,setSaving]=useState(''),[saveError,setSaveError]=useState('');
  const pending=useRef(''),refreshVersion=useRef(0),mounted=useRef(true);
  const refresh=async()=>{
    const version=++refreshVersion.current;
    setLoading(true);setError('');
    try{
      const data=await noticeRequest();
      if(mounted.current&&version===refreshVersion.current)setNotices(old=>{
        // 取得と確認保存が競合しても、同じ通知の既読を未読へ戻さない。
        const read=new Set(old.filter(n=>n.read).map(noticeKey));
        return (Array.isArray(data.notices)?data.notices:[]).map((n:Notice)=>({...n,read:n.read||read.has(noticeKey(n))}));
      });
    }catch(e:any){if(mounted.current&&version===refreshVersion.current)setError(e.message);}
    finally{if(mounted.current&&version===refreshVersion.current)setLoading(false);}
  };
  useEffect(()=>{
    mounted.current=true;void refresh();
    const wake=()=>{if(document.visibilityState==='visible')void refresh();};
    window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
    return()=>{mounted.current=false;refreshVersion.current++;window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);};
  },[]);
  const markRead=async(n:Notice)=>{
    const key=noticeKey(n);
    if(n.read||pending.current)return;
    pending.current=key;setSaving(key);setSaveError('');
    try{
      await noticeRequest({method:'POST',body:JSON.stringify({action:'ackAnnouncement',announcementId:n.id,kind:n.kind})});
      if(mounted.current)setNotices(old=>old.map(v=>noticeKey(v)===key?{...v,read:true}:v));
    }catch(e:any){if(mounted.current)setSaveError(e.message||'確認状態を保存できませんでした。');}
    finally{pending.current='';if(mounted.current)setSaving('');}
  };
  const active=notices.filter(n=>n.active);
  const unread=active.filter(n=>!n.read).length;
  const ordered=[...active].sort((a,b)=>Number(b.important)-Number(a.important)||b.createdAt.localeCompare(a.createdAt));
  const visible=history?[...notices].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)):ordered.slice(0,3);
  return <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-sm" aria-label="お知らせ">
    <div className="flex items-center justify-between flex-wrap gap-2"><h2 className="text-xl font-black">🔔 お知らせ</h2>{!loading&&!error&&<span role="status" className={'rounded-full px-3 py-1 text-sm font-bold '+(unread?'bg-rose-600 text-white':'bg-emerald-100 text-emerald-800')}>{unread?'未読 '+unread+'件':active.length?'確認済み':'新着なし'}</span>}</div>
    <div className="flex items-center justify-between gap-2"><p className="text-sm text-slate-600">{history?'過去のお知らせを含めて表示':'タップして内容を確認'}</p><button type="button" onClick={refresh} disabled={loading} className="min-h-[44px] px-2 font-bold text-blue-800 underline disabled:opacity-50">更新</button></div>
    {loading&&<p role="status" className="text-sm text-slate-600">お知らせを読み込み中…</p>}
    {error&&<p role="alert" className="text-rose-700 text-sm">{error}　更新してください。</p>}
    {!loading&&!error&&!visible.length&&<p className="text-slate-600">{history?'お知らせ履歴はありません。':'現在のお知らせはありません。'}</p>}
    {visible.map(n=>{
      const key=noticeKey(n),isOpen=opened===key;
      return <article key={key} className={'rounded-xl border overflow-hidden '+(n.important?'border-rose-300 bg-rose-50':n.read?'border-slate-200 bg-slate-50':'border-amber-200 bg-amber-50')}>
        <button type="button" aria-expanded={isOpen} disabled={!!saving&&saving!==key} onClick={()=>{setSaveError('');setOpened(isOpen?'':key);if(!isOpen)void markRead(n);}} className="w-full text-left p-3.5 space-y-2 disabled:opacity-70">
          <div className="flex items-center flex-wrap gap-2"><span className={'rounded-md px-2 py-1 text-xs font-bold '+(n.kind==='master'?'bg-emerald-100 text-emerald-900':'bg-blue-100 text-blue-900')}>{n.kind==='master'?(n.category||'マスタ追加'):'管理からのお知らせ'}</span>{n.important&&<span className="text-xs font-bold text-rose-700">重要</span>}<span className="ml-auto text-sm text-slate-600">{n.startDate||dateTime(n.createdAt)}</span></div>
          <div className="flex items-start gap-2">{!n.read&&<span className="mt-2 rounded-full bg-rose-600 w-2.5 h-2.5 shrink-0" aria-label="未読"/>}<span className="flex-1 font-bold text-base leading-6 break-words">{n.title}</span><span aria-hidden="true" className="text-slate-600 shrink-0">{isOpen?'▲':'▼'}</span></div>
          <div className="text-xs font-bold text-slate-600">{!n.active?'公開期間終了　':''}{n.read?'✓ 確認済み':'未読'}</div>
        </button>
        {isOpen&&<div className="px-3.5 pb-4 space-y-3 border-t border-slate-200 pt-3"><p className="text-base leading-7 whitespace-pre-wrap break-words">{n.message}</p><p className="text-sm text-slate-600">表示期間：{n.startDate||'指定なし'} ～ {n.endDate||'指定なし'}</p>{saving===key?<p role="status" className="text-sm">確認状態を保存中…</p>:n.read?<p className="text-emerald-700 font-bold">✓ 確認済み</p>:<><p role="alert" className="text-sm text-rose-700">{saveError||'確認状態はまだ保存されていません。'}</p><button type="button" onClick={()=>void markRead(n)} disabled={!!saving} className="w-full rounded-xl border bg-white p-3 font-bold text-blue-800">確認状態を保存</button></>}</div>}
      </article>;
    })}
    <button type="button" className="w-full min-h-[48px] rounded-xl border border-slate-200 bg-white px-3 py-3 text-base font-bold text-blue-800" onClick={()=>{setHistory(v=>!v);setOpened('');setSaveError('');}}>{history?'← 現在のお知らせに戻る':'お知らせ履歴・すべて見る'+(notices.length?'（'+notices.length+'件）':'')}</button>
  </section>;
}
export default function ReporterMyPage({identity,view,onView,onLogout}:{identity:string;view:'home'|'history'|'devices';onView:(v:ReporterView)=>void;onLogout:()=>void}){
  const [reports,setReports]=useState<Report[]>([]),[devices,setDevices]=useState<Device[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState<Report|null>(null);
  const [date,setDate]=useState(''),[site,setSite]=useState(''),[query,setQuery]=useState({date:'',site:''}),[retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setBusy(true);setError('');setReports([]);setCursor(null);setSelected(null);
    const p=new URLSearchParams({view:view==='home'?'recent':view,...(view==='history'?query:{})});
    fetchHome(p,controller.signal).then(data=>{if(controller.signal.aborted)return;if(view==='devices')setDevices(data.devices||[]);else{setReports(data.reports||[]);setCursor(data.nextCursor||null);}}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return()=>controller.abort();
  },[view,query,retry]);
  const more=async()=>{if(busy||!cursor)return;setBusy(true);setError('');try{const p=new URLSearchParams({view:'history',...query,cursor});const data=await fetchHome(p);setReports(old=>[...old,...(data.reports||[])]);setCursor(data.nextCursor||null);}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  return <main className="max-w-xl mx-auto min-h-screen bg-slate-100 p-4 space-y-5 text-slate-900">
    <header className="bg-slate-900 text-white rounded-2xl p-5 space-y-2"><p className="text-sm text-slate-300">株式会社大和　現場日報</p><h1 className="text-2xl font-black">{view==='history'?'送信履歴':view==='devices'?'ログイン端末':identity+'さんのマイページ'}</h1>{view!=='home'&&<button type="button" onClick={()=>onView('home')} className="underline text-base font-bold">← マイページへ戻る</button>}</header>
    {view==='home'&&<>
      <button type="button" onClick={()=>onView('daily')} className="w-full bg-blue-700 text-white rounded-2xl px-5 py-6 text-xl font-black shadow-sm text-left">日報を作成する <span className="float-right">›</span></button>
      <NoticePanel/>
      <div className="grid grid-cols-2 gap-3"><button type="button" className={button} onClick={()=>onView('history')}>送信履歴 <span className="float-right">›</span></button><button type="button" className={button} onClick={()=>onView('cost')}>現場原価確認 <span className="float-right">›</span></button></div>
      <div className="flex items-center justify-between"><h2 className="font-bold text-xl">最近の送信履歴</h2><button type="button" className="text-blue-700 font-bold underline" onClick={()=>onView('history')}>すべて見る</button></div>
    </>}
    {view==='history'&&<form className="bg-white rounded-2xl border p-4 space-y-3" onSubmit={e=>{e.preventDefault();setQuery({date,site:site.trim()});}}>
      <label className="block text-base font-bold">日付<input type="date" value={date} onChange={e=>setDate(e.target.value)} className="block w-full mt-1 rounded-xl border p-3 text-lg"/></label>
      <label className="block text-base font-bold">現場名<input type="search" value={site} onChange={e=>setSite(e.target.value)} className="block w-full mt-1 rounded-xl border p-3 text-lg" placeholder="現場名で検索"/></label>
      <div className="flex gap-3"><button type="submit" disabled={busy} className="flex-1 rounded-xl bg-blue-700 text-white p-3 font-bold text-lg">検索</button><button type="button" disabled={busy} className="flex-1 border rounded-xl p-3 font-bold text-lg" onClick={()=>{setDate('');setSite('');setQuery({date:'',site:''});}}>条件をクリア</button></div>
    </form>}
    {error&&<div role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{error}<button type="button" className="block underline font-bold mt-2" onClick={()=>setRetry(v=>v+1)}>再読み込み</button></div>}
    {busy&&<p role="status" className="text-base p-3 text-slate-600">読み込み中です。しばらくお待ちください。</p>}
    {view!=='devices'&&<><div className="bg-white rounded-2xl border divide-y overflow-hidden">{reports.map(r=><ReportRow key={r.id} report={r} onClick={()=>setSelected(r)}/>)}{!busy&&!error&&!reports.length&&<p className="p-4 text-slate-600">該当する送信履歴はありません。</p>}</div>{view==='history'&&cursor&&<button type="button" className={button+' text-center'} disabled={busy} onClick={more}>さらに読み込む</button>}{view==='history'&&<p className="text-sm text-slate-600">自分が送信した日報のみ表示します。旧日報は記録された報告者名で判定します。</p>}</>}
    {view==='devices'&&!busy&&!error&&<><p className="text-lg font-bold">有効なログイン：{devices.length}件</p><p className="text-sm text-slate-600">端末の製造番号ではなく、ブラウザ単位のログインです。</p>{devices.map((d,i)=><section key={i} className="bg-white border rounded-2xl p-4 space-y-1"><h2 className="font-bold text-lg">{browserName(d.device||'')}</h2>{d.current&&<p className="text-emerald-700 font-bold">このブラウザ</p>}<p>ログイン：{dateTime(d.createdAt)}</p><p>有効期限：{dateTime(d.expiresAt)}</p></section>)}</>}
    {view==='home'&&<div className="space-y-3"><button type="button" className={button} onClick={()=>onView('devices')}>ログイン端末を確認 <span className="float-right">›</span></button><button type="button" className={button+' text-rose-700'} onClick={()=>{if(window.confirm('ログアウトしますか？'))onLogout();}}>ログアウト</button></div>}
    {selected&&<ReportDetail report={selected} onClose={()=>setSelected(null)}/>}
  </main>;
}
