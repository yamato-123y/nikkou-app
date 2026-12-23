'use client';
import {useEffect,useState} from 'react';
import {readSession} from '../../components/login-gate';
type Session={id:string;device:string;created_at:string;expires_at:string};
type Account={id:string;role:'admin'|'viewer'|'reporter';display_name:string;enabled:boolean;retired:boolean;sessions:Session[];lastLogin:string|null};
type Event={actor:string;action:string;target:string;created_at:string};
const fmt=(s:string|null)=>s?new Date(s).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'―';
const roles={admin:'管理者',viewer:'社長',reporter:'日報送信'};
const actions:Record<string,string>={login_success:'ログイン成功',login_failed:'ログイン失敗',account_created:'アカウント登録',resetPassword:'パスワード再設定',setEnabled:'利用状態変更',revokeAll:'全端末解除',revokeDevice:'端末解除'};
const btn='px-3 py-2 border rounded-lg text-sm font-semibold bg-white hover:bg-slate-50 disabled:opacity-50';
export default function Accounts(){
  const [data,setData]=useState<{accounts:Account[];candidates:string[];viewerExists:boolean;events:Event[]}|null>(null);
  const [selected,setSelected]=useState<string|null>(null),[newName,setNewName]=useState(''),[newRole,setNewRole]=useState<'reporter'|'viewer'>('reporter');
  const [pw,setPw]=useState(''),[repeat,setRepeat]=useState(''),[editing,setEditing]=useState<'create'|'reset'|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
  const refresh=async()=>{const r=await fetch('/api/login-admin',{cache:'no-store'});const j=await r.json();if(!r.ok)throw new Error(j.error||'取得に失敗しました。');setData(j);};
  useEffect(()=>{void readSession('staff').then(s=>{if(s?.role!=='admin')throw new Error('管理者としてログインしてください。');return refresh();}).catch(e=>setMsg(e.message));},[]);
  const action=async(body:any)=>{
    setBusy(true);setMsg('');
    try{
      const r=await fetch('/api/login-admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();
      if(!r.ok)throw new Error(j.error||'操作に失敗しました。');
      setPw('');setRepeat('');setEditing(null);
      if(j.relogin){alert('現在の管理者の認証を解除しました。管理画面で再ログインしてください。');location.href='/admin';return;}
      await refresh();setMsg('変更を保存しました。');
    }catch(e:any){setMsg(e.message);}finally{setBusy(false);}
  };
  const openEditor=(mode:'create'|'reset')=>{setEditing(mode);setPw('');setRepeat('');setMsg('');};
  const account=data?.accounts.find(x=>x.id===selected);
  const passwordMin=(editing==='create'?newRole:account?.role)==='viewer'?8:12;
  const submitPassword=()=>{if(pw.length<passwordMin||pw.length>128||pw.trim()!==pw||pw!==repeat){setMsg(`${passwordMin}文字以上128文字以下（前後空白なし）で、確認欄と一致するパスワードにしてください。`);return;}
    if(editing==='create'&&newRole==='reporter'&&!newName){setMsg('報告者を選択してください。');return;}
    if(editing==='reset'&&!confirm('パスワードを再設定すると、そのアカウントの既存ログインは全て無効になります。実行しますか？'))return;
    void action(editing==='create'?{action:'create',role:newRole,name:newName,password:pw}:{action:'resetPassword',id:selected,password:pw});
  };
  return <main className="min-h-screen bg-slate-100 p-4 md:p-8 text-slate-900 font-sans"><div className="max-w-6xl mx-auto space-y-5">
    <header className="flex flex-wrap gap-3 items-center justify-between bg-white border rounded-2xl p-5"><div><h1 className="text-xl font-bold">🔐 ログイン・アカウント管理</h1><p className="text-sm text-slate-600 mt-1">職長・社長・管理者の利用状態と認証端末を管理します。</p></div><a href="/admin" className={btn}>← 管理画面へ戻る</a></header>
    {msg&&<div role="status" className="bg-white border rounded-xl p-3 font-semibold">{msg}</div>}
    {data&&<>
      <div className="grid grid-cols-3 gap-2 md:gap-4">{[['登録数',data.accounts.length],['利用可能',data.accounts.filter(a=>a.enabled&&!a.retired).length],['停止中',data.accounts.filter(a=>!a.enabled||a.retired).length]].map(([n,v])=><div className="rounded-xl bg-white p-4 border" key={n}><p className="text-xs text-slate-600">{n}</p><strong className="text-2xl">{v}</strong></div>)}</div>
      <section className="bg-white border rounded-2xl p-4 space-y-3"><div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="font-bold">アカウント一覧</h2><div className="flex gap-2"><button className={btn} disabled={busy} onClick={()=>void refresh().catch(e=>setMsg(e.message))}>更新</button><button className="bg-blue-700 text-white rounded-lg px-4 py-2 font-bold" onClick={()=>{setNewRole('reporter');setNewName('');openEditor('create');}}>＋ 新規登録</button></div></div>
      {!data.viewerExists&&<p className="bg-amber-50 text-amber-900 p-3 rounded-lg text-sm">社長アカウントが未登録です。「新規登録」から作成してください。</p>}
      <div className="overflow-x-auto"><table className="w-full text-sm whitespace-nowrap"><thead className="bg-slate-100 text-left"><tr>{['氏名','区分','利用状況','最終ログイン','有効端末','操作'].map(t=><th className="p-3" key={t}>{t}</th>)}</tr></thead><tbody>{data.accounts.map(a=><tr key={a.id} className="border-b"><td className="p-3 font-bold">{a.display_name}</td><td>{roles[a.role]}</td><td><span className={a.enabled&&!a.retired?'text-emerald-700':'text-rose-700'}>{a.retired?'退職済み':a.enabled?'利用可能':'停止中'}</span></td><td>{fmt(a.lastLogin)}</td><td>{a.sessions.length}台</td><td className="p-2"><button className={btn} onClick={()=>{setSelected(a.id);setEditing(null);}}>詳細・設定</button></td></tr>)}</tbody></table></div>
      </section>
      {account&&<section className="bg-white border rounded-2xl p-5 space-y-4"><div className="flex justify-between"><h2 className="font-bold text-lg">{account.display_name} のログイン情報</h2><button className={btn} onClick={()=>{setSelected(null);setEditing(null);}}>閉じる</button></div>
      <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy} onClick={()=>openEditor('reset')}>パスワード再設定</button>{account.role!=='admin'&&<button className={btn} disabled={busy||account.retired} onClick={()=>{if(confirm(account.enabled?'利用を停止しますか？ 全端末からログアウトされます。':'利用を再開しますか？'))void action({action:'setEnabled',id:account.id,enabled:!account.enabled});}}>{account.enabled?'利用停止':'利用再開'}</button>}<button className={btn+' text-rose-700'} disabled={busy} onClick={()=>{if(confirm('すべての端末を強制ログアウトしますか？'))void action({action:'revokeAll',id:account.id});}}>全端末ログアウト</button></div>
      <h3 className="font-bold text-sm">有効な端末</h3>{!account.sessions.length?<p className="text-sm text-slate-500">有効な端末はありません。</p>:account.sessions.map(s=><div className="border rounded-xl p-3 flex flex-wrap justify-between gap-2 items-center" key={s.id}><div className="min-w-0 flex-1"><div className="text-sm break-all">{s.device}</div><div className="text-xs text-slate-500">開始 {fmt(s.created_at)} ／ 期限 {fmt(s.expires_at)}</div></div><button className={btn} disabled={busy} onClick={()=>{if(confirm('この端末をログアウトしますか？'))void action({action:'revokeDevice',id:account.id,sessionId:s.id});}}>解除</button></div>)}</section>}
      {editing&&<section role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"><div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4"><h2 className="font-bold text-lg">{editing==='create'?'アカウント新規登録':(account?.display_name||'')+' のパスワード再設定'}</h2>
        {editing==='create'&&<><label className="block text-sm">区分<select className="w-full border rounded-lg p-3 mt-1" value={newRole} onChange={e=>setNewRole(e.target.value as any)}><option value="reporter">日報送信</option>{!data.viewerExists&&<option value="viewer">社長モード</option>}</select></label>{newRole==='reporter'&&<label className="block text-sm">報告者<select className="w-full border rounded-lg p-3 mt-1" value={newName} onChange={e=>setNewName(e.target.value)}><option value="">選択してください</option>{data.candidates.map(n=><option key={n}>{n}</option>)}</select></label>}</>}
        <label className="block text-sm">新しいパスワード（{passwordMin}文字以上）<input className="block border p-3 rounded-lg w-full mt-1" type="password" autoComplete="new-password" value={pw} maxLength={128} onChange={e=>setPw(e.target.value)}/></label>
        <label className="block text-sm">確認用<input className="block border p-3 rounded-lg w-full mt-1" type="password" autoComplete="new-password" value={repeat} maxLength={128} onChange={e=>setRepeat(e.target.value)}/></label>
        <p className="text-xs text-slate-600">既存のパスワードは確認できません。新しいものを本人に安全な方法で伝えてください。</p>{msg&&<p role="alert" className="text-sm text-rose-700">{msg}</p>}
        <div className="flex justify-end gap-2"><button className={btn} disabled={busy} onClick={()=>{setEditing(null);setPw('');setRepeat('');}}>キャンセル</button><button className="bg-blue-700 text-white px-4 py-2 rounded-lg disabled:opacity-50" disabled={busy} onClick={submitPassword}>保存</button></div>
      </div></section>}
      <section className="bg-white border rounded-2xl p-4"><h2 className="font-bold mb-3">直近のログイン・管理操作履歴（100件）</h2><div className="max-h-96 overflow-auto divide-y">{data.events.map((e,i)=><div key={i} className="py-2 flex flex-wrap gap-3 text-sm"><span className="text-slate-500">{fmt(e.created_at)}</span><span className="font-medium">{actions[e.action]||e.action}</span><span>{e.target.replace(/^reporter:/,'')}</span></div>)}</div></section>
      <p className="text-sm text-slate-600">日報送信30日／社長24時間／管理8時間。停止・退職・パスワード変更・強制ログアウトは期限前でもサーバー側で無効化されます。</p>
    </>}
  </div></main>;
}
