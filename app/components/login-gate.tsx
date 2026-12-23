'use client';
import {useEffect,useState,type FormEvent} from 'react';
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
  const submit=async(e:FormEvent)=>{e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{const s=await loginSession('reporter',pw,name.trim());setPw('');onLogin(s.name);}catch(e:any){setError(e.message);}finally{setBusy(false);}
  };
  return <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4"><form onSubmit={submit} className="w-full max-w-sm bg-white border rounded-2xl shadow-sm p-6 space-y-4">
    <h1 className="text-xl font-black text-slate-900">📱 現場日報入力</h1><p className="text-sm text-slate-600">株式会社大和</p>
    <label className="block font-bold text-sm">報告者名<input value={name} onChange={e=>setName(e.target.value)} autoComplete="username" required maxLength={80} className="mt-1 w-full border rounded-xl p-3" placeholder="登録された報告者名"/></label>
    <label className="block font-bold text-sm">パスワード<input type="password" value={pw} onChange={e=>setPw(e.target.value)} autoComplete="current-password" required maxLength={128} className="mt-1 w-full border rounded-xl p-3"/></label>
    <p className="text-xs text-slate-600">この端末で30日間ログイン状態を保持します。共用端末では使用後にログアウトしてください。</p>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <button disabled={busy} className="w-full rounded-xl bg-slate-900 text-white p-3 font-bold disabled:opacity-50">{busy?'確認中…':'ログイン'}</button>
  </form></div>;
}
