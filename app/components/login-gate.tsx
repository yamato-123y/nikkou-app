'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
export async function loginSession(role:'admin'|'viewer'|'reporter',password:string,name?:string){
  const res=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,password,name})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||'ログインに失敗しました。');
  return data;
}
export async function logoutSession(mode:'staff'|'reporter'){
  const res=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout',mode})});
  if(!res.ok)throw new Error('ログアウトできませんでした。通信状態を確認してください。');
}
export async function readSession(mode:'staff'|'reporter'){
  const res=await fetch('/api/session?mode='+mode,{cache:'no-store'});
  if(!res.ok)throw new Error('ログイン状態を確認できませんでした。');
  return (await res.json()).session;
}
export default function ReporterLogin({onLogin}:{onLogin:(name:string)=>void}){
  const [name,setName]=useState(''),[pw,setPw]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const submitting=useRef(false);
  const [names,setNames]=useState<string[]|null>(null),[loadError,setLoadError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setLoadError('');setNames(null);
    void fetch('/api/session?mode=reporter&choices=1',{cache:'no-store',signal:controller.signal})
      .then(async res=>{const data=await res.json();if(!res.ok||!Array.isArray(data.reporters))throw new Error('報告者を取得できませんでした。');
        const available=data.reporters.filter((value:unknown):value is string=>typeof value==='string');
        if(!controller.signal.aborted){setNames(available);setName(current=>available.includes(current)?current:'');}})
      .catch(()=>{if(!controller.signal.aborted)setLoadError('報告者を取得できませんでした。通信状況を確認して再読み込みしてください。');});
    return ()=>controller.abort();
  },[attempt]);
  const submit=async(e:FormEvent)=>{e.preventDefault();if(submitting.current||!name||!names?.includes(name)||pw.length<12)return;submitting.current=true;setBusy(true);setError('');
    try{const s=await loginSession('reporter',pw,name);setPw('');onLogin(s.name);}catch(e:any){setError(e.message);}finally{submitting.current=false;setBusy(false);}
  };
  return <div className="min-h-screen bg-slate-100 flex items-center justify-center p-3 sm:p-5"><form onSubmit={submit} className="w-full max-w-lg bg-white border rounded-2xl shadow-sm p-5 sm:p-7 space-y-6">
    <header className="space-y-1"><h1 className="text-2xl sm:text-3xl font-black text-slate-900">📱 現場日報入力</h1><p className="text-base sm:text-lg text-slate-600">株式会社大和</p></header>
    <fieldset disabled={busy} className="space-y-3"><legend className="font-bold text-xl">報告者を選択</legend>
      {loadError?<div className="space-y-3"><p role="alert" className="text-base text-rose-700">{loadError}</p><button type="button" className="w-full border rounded-xl p-3 font-bold text-lg" onClick={()=>setAttempt(v=>v+1)}>再読み込み</button></div>:names===null?<p role="status" className="text-base text-slate-600">報告者を読み込み中…</p>:names.length===0?<p role="status" className="text-base text-slate-600">登録済みの報告者はいません。管理者に確認してください。</p>:<div className="grid grid-cols-3 gap-2 sm:gap-3">
        {names.map(n=><label key={n} className={'relative min-h-[64px] flex items-center justify-center text-center break-all rounded-xl border-2 px-2 py-3 text-lg sm:text-xl font-bold cursor-pointer focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2 '+(name===n?'bg-blue-700 border-blue-700 text-white':'bg-white border-slate-300 text-slate-900')}>
          <input type="radio" className="sr-only" name="reporter" value={n} checked={name===n} onChange={()=>{setName(n);setPw('');setError('');}} required/><span>{n}</span>{name===n&&<span aria-hidden="true" className="absolute top-1 right-2 text-sm">✓</span>}
        </label>)}
      </div>}
    </fieldset>
    <label className="block font-bold text-xl">パスワード<input type="password" inputMode="numeric" value={pw} onChange={e=>setPw(e.target.value)} autoComplete="current-password" required minLength={12} maxLength={128} disabled={busy||!name} className="mt-2 w-full border-2 border-slate-300 rounded-xl px-4 py-4 text-xl focus:border-blue-600 focus:outline-none disabled:bg-slate-100" placeholder="パスワードを入力"/></label>
    {error&&<p role="alert" className="text-base text-red-700">{error}</p>}
    <button disabled={busy||!name||pw.length<12||!names?.includes(name)} className="w-full rounded-xl bg-slate-900 text-white py-4 px-3 font-bold text-xl disabled:opacity-50">{busy?'ログイン中…':'ログイン'}</button>
    {busy&&<div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-lg font-bold text-blue-900"><span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-full border-2 border-blue-200 border-t-blue-700 animate-spin motion-reduce:animate-none"/><span>ログイン中です。しばらくお待ちください。</span></div>}
    <p className="text-base leading-relaxed text-slate-600">この端末では30日間ログイン状態を保持します。共用端末では使用後にログアウトしてください。</p>
  </form></div>;
}
