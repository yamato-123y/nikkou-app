'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { exportWorkerRoster } from './roster-export';

type WorkerProfile = {
  updated_at?: string | null;
  id?: string;
  worker_name: string;
  full_name?: string | null;
  employee_no?: string | null;
  employment_type?: string | null;
  hire_date?: string | null;
  birth_date?: string | null;
  blood_type?: string | null;
  address?: string | null;
  emergency_contact?: string | null;
  notes?: string | null;
};

type Qualification = {
  id?: string;
  worker_name: string;
  category?: string | null;
  qualification_name: string;
  certificate_no?: string | null;
  acquired_date?: string | null;
  expiry_date?: string | null;
  issuing_body?: string | null;
  notes?: string | null;
};

type HealthCheck = {
  id?: string;
  worker_name: string;
  exam_date: string;
  systolic?: number | string | null;
  diastolic?: number | string | null;
  judgement?: string | null;
  next_due_date?: string | null;
  notes?: string | null;
};

type WorkerDocument = {
  id: string;
  worker_name: string;
  document_type: string;
  title?: string | null;
  file_path: string;
  mime_type?: string | null;
  file_size?: number | null;
  uploaded_at?: string | null;
};

type ExcelImportRow = {
  worker_name: string;
  source_worker_name: string;
  category: string;
  qualification_name: string;
  certificate_no: string;
  acquired_date: string;
  source_sheet: string;
  source_row: number;
  status: 'new' | 'rename' | 'duplicate' | 'unmatched';
  reason?: string;
  existingDocumentId?: string;
};

type ExcelImportPreview = {
  fileName: string;
  rows: ExcelImportRow[];
  summary: { sheets: number; total: number; newCount: number; duplicateCount: number; unmatchedCount: number };
};


type RosterImportQualification = { category: string; qualification_name: string };
type RosterImportRow = {
  worker_name: string;
  source_full_name: string;
  furigana: string;
  roster_no: string;
  job_type: string;
  experience_years: string;
  hire_date: string;
  birth_date: string;
  blood_type: string;
  address: string;
  emergency_contact: string;
  health_exam_date: string;
  systolic: string;
  diastolic: string;
  qualifications: RosterImportQualification[];
  source_sheet: string;
  source_row: number;
  status: 'matched' | 'unmatched';
  reason?: string;
  profileAction?: 'new' | 'fill' | 'unchanged' | 'unmatched';
  fillableFields?: string[];
  newHealth?: boolean;
  newQualifications?: number;
};

type RosterImportPreview = {
  fileName: string;
  rows: RosterImportRow[];
  summary: {
    sheets: number;
    workers: number;
    matched: number;
    unmatched: number;
    newProfiles: number;
    fillProfiles: number;
    newHealth: number;
    newQualifications: number;
  };
};


type QualificationPackEntry = {
  sourceWorker: string;
  sourceSheet: string;
  imageIndex: number;
  file: string;
  title: string;
  mimeType: string;
  size: number;
  originalFormat?: string;
  sha256?: string;
};

type QualificationPackManifest = {
  format: 'yamato-worker-qualification-pack';
  version: number;
  sourceFile?: string;
  imagePolicy?: any;
  workers?: string[];
  entries: QualificationPackEntry[];
};

type QualificationPackPreviewRow = QualificationPackEntry & {
  worker_name: string;
  status: 'new' | 'rename' | 'duplicate' | 'unmatched';
  reason?: string;
  existingDocumentId?: string;
};

type QualificationPackPreview = {
  fileName: string;
  sourceFile: string;
  rows: QualificationPackPreviewRow[];
  summary: { total: number; matchedWorkers: number; newCount: number; renameCount: number; duplicateCount: number; unmatchedCount: number };
};

type HealthPackEntry = {
  sourceWorker: string;
  examDate: string;
  examType: string;
  hospital: string;
  file: string;
  title: string;
  mimeType: string;
  size: number;
  sourcePdf: string;
  page: number;
  sha256?: string;
  sourceKey: string;
};

type HealthPackManifest = {
  format: 'yamato-worker-health-pack';
  version: number;
  sourceFiles?: string[];
  imagePolicy?: any;
  entries: HealthPackEntry[];
};

type HealthPackPreviewRow = HealthPackEntry & {
  worker_name: string;
  status: 'new' | 'duplicate' | 'unmatched';
  reason?: string;
  recordExists?: boolean;
  documentExists?: boolean;
};

type HealthPackPreview = {
  fileName: string;
  rows: HealthPackPreviewRow[];
  summary: { total: number; matchedWorkers: number; newCount: number; duplicateCount: number; unmatchedCount: number };
};

const healthMetaValue = (notes: any, label: string) => {
  const line = String(notes || '').split(/\r?\n/).find((x) => x.startsWith(`${label}：`));
  return line ? line.slice(label.length + 1).trim() : '';
};

const setHealthMetaValue = (notes: any, label: string, value: string) => {
  const lines = String(notes || '').split(/\r?\n/).filter(Boolean).filter((x) => !x.startsWith(`${label}：`));
  const v = String(value || '').trim();
  if (v) lines.unshift(`${label}：${v}`);
  return lines.join('\n');
};


// 既存資格の作業員名にある前後の空白・全角半角差を表示時だけ吸収する（DBは書き換えない）。
const normalizeWorkerName = (value: any) =>
  String(value ?? '')
    .normalize('NFKC')
    .replace(/[\s　]+/g, '')
    .replace(/[・･]/g, '')
    .toLowerCase();

const trimWorkerName = (value: unknown) => String(value ?? '').trim();
// マスタ名が一意の場合だけ照合する。名前・保存済みデータは変更しない。
const uniqueWorkerMatch = (stored: unknown, master: string, names: string[], key = trimWorkerName) => {
  const k = key(master);
  return !!k && key(stored) === k && names.filter(n => key(n) === k).length === 1;
};

const escapeHtml = (value: any) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

// 資格証取込パックは「無圧縮ZIP」で作成する。
// JPEG自体が圧縮済みなので容量差は小さく、ブラウザだけで安全に展開できる。
type StoredZipEntry = { name: string; method: number; compressedSize: number; uncompressedSize: number; localOffset: number };

const parseStoredZip = async (file: File) => {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
    if (u32(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('資格証取込パックを開けませんでした。');
  const entryCount = u16(eocd + 10);
  let cursor = u32(eocd + 16);
  const decoder = new TextDecoder('utf-8');
  const entries: StoredZipEntry[] = [];
  for (let i = 0; i < entryCount; i += 1) {
    if (u32(cursor) !== 0x02014b50) throw new Error('資格証取込パックの形式が正しくありません。');
    const method = u16(cursor + 10);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLen = u16(cursor + 28);
    const extraLen = u16(cursor + 30);
    const commentLen = u16(cursor + 32);
    const localOffset = u32(cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLen));
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = (name: string) => {
    const e = entries.find((x) => x.name === name);
    if (!e) throw new Error(`取込パック内のファイルが見つかりません：${name}`);
    if (e.method !== 0) throw new Error('この取込パックは対応していない圧縮形式です。');
    if (u32(e.localOffset) !== 0x04034b50) throw new Error('取込パックの画像位置を確認できませんでした。');
    const nameLen = u16(e.localOffset + 26);
    const extraLen = u16(e.localOffset + 28);
    const start = e.localOffset + 30 + nameLen + extraLen;
    return bytes.slice(start, start + e.compressedSize);
  };
  const manifestBytes = readEntry('manifest.json');
  const manifest = JSON.parse(decoder.decode(manifestBytes)) as QualificationPackManifest;
  if (manifest?.format !== 'yamato-worker-qualification-pack' || !Array.isArray(manifest?.entries)) {
    throw new Error('大和の資格証取込パックではありません。');
  }
  return { manifest, readEntry };
};

const parseHealthStoredZip = async (file: File) => {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
    if (u32(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('健康診断書取込パックを開けませんでした。');
  const entryCount = u16(eocd + 10);
  let cursor = u32(eocd + 16);
  const decoder = new TextDecoder('utf-8');
  const entries: StoredZipEntry[] = [];
  for (let i = 0; i < entryCount; i += 1) {
    if (u32(cursor) !== 0x02014b50) throw new Error('健康診断書取込パックの形式が正しくありません。');
    const method = u16(cursor + 10);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLen = u16(cursor + 28);
    const extraLen = u16(cursor + 30);
    const commentLen = u16(cursor + 32);
    const localOffset = u32(cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLen));
    entries.push({ name, method, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = (name: string) => {
    const e = entries.find((x) => x.name === name);
    if (!e) throw new Error(`取込パック内のファイルが見つかりません：${name}`);
    if (e.method !== 0) throw new Error('この健康診断書取込パックは対応していない圧縮形式です。');
    if (u32(e.localOffset) !== 0x04034b50) throw new Error('取込パックの画像位置を確認できませんでした。');
    const nameLen = u16(e.localOffset + 26);
    const extraLen = u16(e.localOffset + 28);
    const start = e.localOffset + 30 + nameLen + extraLen;
    return bytes.slice(start, start + e.compressedSize);
  };
  const manifest = JSON.parse(decoder.decode(readEntry('manifest.json'))) as HealthPackManifest;
  if (manifest?.format !== 'yamato-worker-health-pack' || !Array.isArray(manifest?.entries)) {
    throw new Error('大和の健康診断書取込パックではありません。');
  }
  return { manifest, readEntry };
};

const ADMIN_PASSWORD = '19770323';

const emptyProfile = (name: string): WorkerProfile => ({
  worker_name: name,
  full_name: '', employee_no: '', employment_type: '', hire_date: '', birth_date: '',
  blood_type: '', address: '', emergency_contact: '', notes: ''
});

const emptyQualification = (name: string): Qualification => ({
  worker_name: name, category: '技能講習', qualification_name: '', certificate_no: '', acquired_date: '', expiry_date: '', issuing_body: '', notes: ''
});

const emptyHealth = (name: string): HealthCheck => ({
  worker_name: name, exam_date: '', systolic: '', diastolic: '', judgement: '', next_due_date: '', notes: ''
});

const fmtDate = (value?: string | null) => {
  if (!value) return '-';
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('ja-JP');
};

const isWithinDays = (date?: string | null, days = 60) => {
  if (!date) return false;
  const target = new Date(`${date}T00:00:00`).getTime();
  if (Number.isNaN(target)) return false;
  const diff = target - Date.now();
  return diff >= 0 && diff <= days * 86400000;
};

const isExpired = (date?: string | null) => {
  if (!date) return false;
  const target = new Date(`${date}T23:59:59`).getTime();
  return !Number.isNaN(target) && target < Date.now();
};

const compressImage = async (file: File): Promise<File> => {
  if (!file.type.startsWith('image/')) return file;
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = objectUrl;
    });
    const maxSide = 2200;
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || 'document';
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

function LedgerDialog({title, busy, close, children}: {title:string; busy:boolean; close:()=>void; children:import('react').ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
  return <dialog ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close();}} className="w-[calc(100%-2rem)] max-w-3xl max-h-[85vh] overflow-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40"><div className="sticky top-0 bg-white border-b px-4 py-3 flex justify-between items-center gap-3 z-10"><h3 className="font-bold">{title}</h3><button type="button" disabled={busy} onClick={close} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40">閉じる</button></div><div className="p-4 space-y-3">{children}</div></dialog>;
}

export default function WorkerLedgerPage() {
  const [isAuthed, setIsAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [workers, setWorkers] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<WorkerProfile[]>([]);
  const [qualifications, setQualifications] = useState<Qualification[]>([]);
  const [healthChecks, setHealthChecks] = useState<HealthCheck[]>([]);
  const [documents, setDocuments] = useState<WorkerDocument[]>([]);
  const [selectedWorker, setSelectedWorker] = useState('');
  const [tab, setTab] = useState<'overview' | 'profile' | 'qualification' | 'health' | 'documents'>('overview');
  const [detailOpen, setDetailOpen] = useState(false);
  const [editor, setEditor] = useState<''|'profile'|'qualification'|'health'|'qdoc'|'hdoc'|'other'>('');
  const [section, setSection] = useState<'dashboard' | 'ledger' | 'qualifications' | 'health' | 'output'>('dashboard');
  const [overviewFilter, setOverviewFilter] = useState('');
  const [qualificationSearch, setQualificationSearch] = useState('');
  const [qualificationView, setQualificationView] = useState<'list'|'matrix'>('list');
  const [healthFilter, setHealthFilter] = useState('');
  const [query, setQuery] = useState('');
  const [ledgerScope, setLedgerScope] = useState<'active'|'retired'|'all'>('active');
  const [outputScope, setOutputScope] = useState<'active'|'retired'|'all'>('active');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [profileDraft, setProfileDraft] = useState<WorkerProfile>(emptyProfile(''));
  const [qualificationDraft, setQualificationDraft] = useState<Qualification>(emptyQualification(''));
  const [healthDraft, setHealthDraft] = useState<HealthCheck>(emptyHealth(''));
  const [docType, setDocType] = useState('safety');
  const [docTitle, setDocTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [excelImportLoading, setExcelImportLoading] = useState(false);
  const [excelImportPreview, setExcelImportPreview] = useState<ExcelImportPreview | null>(null);
  const [rosterImportLoading, setRosterImportLoading] = useState(false);
  const [rosterImportPreview, setRosterImportPreview] = useState<RosterImportPreview | null>(null);
  const [qualificationPackLoading, setQualificationPackLoading] = useState(false);
  const [qualificationPackFile, setQualificationPackFile] = useState<File | null>(null);
  const [qualificationPackPreview, setQualificationPackPreview] = useState<QualificationPackPreview | null>(null);
  const [qualificationPackProgress, setQualificationPackProgress] = useState('');
  const [healthPackLoading, setHealthPackLoading] = useState(false);
  const [healthPackFile, setHealthPackFile] = useState<File | null>(null);
  const [healthPackPreview, setHealthPackPreview] = useState<HealthPackPreview | null>(null);
  const [healthPackProgress, setHealthPackProgress] = useState('');
  const [printSelectedWorkers, setPrintSelectedWorkers] = useState<string[]>([]);

  const token = () => sessionStorage.getItem('yamato-admin-token') || '';

  const api = async (url: string, init: RequestInit = {}) => {
    const response = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers: {
        'x-admin-password': token(),
        ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(init.headers || {})
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || '処理に失敗しました。');
    return data;
  };

  const loadAll = async () => {
    try {
      setLoading(true);
      setError('');
      const [settingsRes, ledger] = await Promise.all([
        fetch('/api/settings', { cache: 'no-store' }),
        api('/api/worker-ledger')
      ]);
      if (!settingsRes.ok) throw new Error('作業員マスタの取得に失敗しました。');
      const settings = await settingsRes.json();
      const masterWorkers = Array.isArray(settings?.workers) ? settings.workers : [];
      setWorkers(masterWorkers);
      setProfiles(Array.isArray(ledger?.profiles) ? ledger.profiles : []);
      setQualifications(Array.isArray(ledger?.qualifications) ? ledger.qualifications : []);
      setHealthChecks(Array.isArray(ledger?.healthChecks) ? ledger.healthChecks : []);
      setDocuments(Array.isArray(ledger?.documents) ? ledger.documents : []);
      const first = selectedWorker || (masterWorkers[0]?.name ?? masterWorkers[0] ?? '');
      if (first) setSelectedWorker(String(first));
    } catch (e: any) {
      console.error(e);
      setError(e?.message || '読み込みに失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const ok = sessionStorage.getItem('yamato-admin-auth') === 'admin' && !!sessionStorage.getItem('yamato-admin-token');
    setIsAuthed(ok);
  }, []);

  useEffect(() => {
    if (isAuthed) loadAll();
  }, [isAuthed]);

  const workerNames = useMemo(() => workers.map((w: any) => String(typeof w === 'string' ? w : w?.name || '')).filter(Boolean), [workers]);
  const sameWorker = (stored: unknown, master: string) => uniqueWorkerMatch(stored, master, workerNames);
  const sameQualificationWorker = (stored: unknown, master: string) => uniqueWorkerMatch(stored, master, workerNames, normalizeWorkerName);
  const profileFor = (name: string) => {
    const matches = profiles.filter(x => sameWorker(x.worker_name, name));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const ambiguousWorkers = workerNames.filter(n => !sameWorker(n, n));

  useEffect(() => {
    if (!selectedWorker) return;
    const found = profileFor(selectedWorker);
    setProfileDraft(found ? { ...found } : emptyProfile(selectedWorker));
    setQualificationDraft(emptyQualification(selectedWorker));
    setHealthDraft(emptyHealth(selectedWorker));
    setDocTitle('');
  }, [selectedWorker, profiles, workerNames]);
  useEffect(()=>{setEditor('');},[selectedWorker, tab, section, detailOpen]);

  const selectedQualifications = qualifications.filter((x) => sameQualificationWorker(x.worker_name, selectedWorker));
  const selectedHealth = healthChecks.filter((x) => sameWorker(x.worker_name, selectedWorker));
  const selectedDocuments = documents.filter((x) => sameWorker(x.worker_name, selectedWorker));
  const selectedQualificationDocuments = selectedDocuments.filter((x) => x.document_type === 'qualification');
  const selectedHealthDocuments = selectedDocuments.filter((x) => x.document_type === 'health');
  const selectedSavedProfile = profileFor(selectedWorker) || null;

  const hasRegisteredProfile = (name: string) => !!profileFor(name);

  const summaryFor = (name: string) => {
    const q = qualifications.filter((x) => sameQualificationWorker(x.worker_name, name));
    const h = healthChecks.filter((x) => sameWorker(x.worker_name, name)).sort((a, b) => String(b.exam_date || '').localeCompare(String(a.exam_date || '')))[0];
    const warning = q.some((x) => isExpired(x.expiry_date) || isWithinDays(x.expiry_date, 60));
    return { qCount: q.length, healthDate: h?.exam_date || '', warning };
  };

  const todayKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  const retirementDateFor = (name: string) => String(workers.find(w => typeof w !== 'string' && w?.name === name)?.retirementDate || '');
  // 管理画面と同じ判定：退職日は在籍最終日、翌日から退職済み。
  const retiredNames = workerNames.filter(name => { const date = retirementDateFor(name); return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < todayKey; });
  const activeNames = workerNames.filter(name => !retiredNames.includes(name));
  const scopedNames = (scope: 'active'|'retired'|'all') => scope==='active' ? activeNames : scope==='retired' ? retiredNames : workerNames;
  const ledgerNames = scopedNames(ledgerScope);
  const outputNames = scopedNames(outputScope);
  const visibleWorkers = ledgerNames.filter(name => name.includes(query.trim()));
  const scopeButtons = (scope: 'active'|'retired'|'all', change: (value: 'active'|'retired'|'all')=>void) => <div className="grid grid-cols-3 gap-1 mt-3">{([['active','在籍中',activeNames.length],['retired','退職済み',retiredNames.length],['all','すべて',workerNames.length]] as const).map(([key,label,count])=><button key={key} type="button" aria-pressed={scope===key} onClick={()=>change(key)} className={`rounded-lg border px-2 py-2 text-xs ${scope===key?'bg-blue-700 border-blue-700 text-white font-bold':'bg-white text-slate-700'}`}>{label}<span className="block mt-1">{count}人</span></button>)}</div>;
  useEffect(()=>{
    if (!ledgerNames.includes(selectedWorker)) setSelectedWorker(ledgerNames[0] || '');
  }, [workers, ledgerScope, selectedWorker, todayKey]);
  useEffect(()=>{
    setPrintSelectedWorkers(prev=>prev.filter(name=>outputNames.includes(name)));
  }, [workers, outputScope, todayKey]);
  const qualificationNames = Array.from(new Set(qualifications.map(q => q.qualification_name.trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'ja'));
  const suggestedNames = Array.from(new Set([...qualificationNames, '車両系建設機械（解体用）','車両系建設機械（整地等）','玉掛け','ガス溶接','石綿作業主任者','足場の組立て等作業主任者','小型移動式クレーン','高所作業車','フルハーネス','普通自動車免許']));
  const status = (date?: string | null) => {
    if (!date) return '期限未設定';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) return '期限要確認';
    if (date < todayKey) return '期限切れ';
    return (Date.parse(date)-Date.parse(todayKey))/86400000 <= 60 ? '60日以内' : '有効';
  };
  const healthKinds = Array.from(new Set(['一般健康診断','石綿健診','じん肺健診', ...healthChecks.map(h=>healthMetaValue(h.notes,'健診種類') || '種類未設定') ]));
  const latestHealth = (name: string, kind: string) => healthChecks.filter(h=>sameWorker(h.worker_name, name) && (healthMetaValue(h.notes,'健診種類')||'種類未設定')===kind).sort((a,b)=>String(b.exam_date).localeCompare(String(a.exam_date)))[0];
  const qFor = (name: string, qname: string) => qualifications.filter(q=>sameQualificationWorker(q.worker_name, name) && q.qualification_name.trim()===qname);
  const qStatus = (name: string, qname: string) => { const states=qFor(name,qname).map(q=>status(q.expiry_date)); return ['有効','60日以内','期限未設定','期限要確認','期限切れ'].find(x=>states.includes(x)) || '未登録'; };
  const openWorker = (name: string, next: typeof tab) => { setLedgerScope(retiredNames.includes(name)?'retired':'active'); setSelectedWorker(name); setTab(next); setDetailOpen(true); setSection('ledger'); };
  const busy = saving || uploading || excelImportLoading || rosterImportLoading || qualificationPackLoading || healthPackLoading;
  const profileDirty = (['full_name','employee_no','employment_type','hire_date','birth_date','blood_type','address','emergency_contact','notes'] as const).some(k=>String(profileDraft[k]||'')!==String(selectedSavedProfile?.[k]||''));
  const qualificationDirty = JSON.stringify(qualificationDraft)!==JSON.stringify(emptyQualification(selectedWorker));
  const healthDirty = JSON.stringify(healthDraft)!==JSON.stringify(emptyHealth(selectedWorker));
  const canLeaveWorker = () => !busy && (!(profileDirty || qualificationDirty || healthDirty || docTitle.trim()) || window.confirm('未保存の入力があります。移動してもよろしいですか？'));
  const showWorker = (name: string) => { if (name!==selectedWorker && detailOpen && !canLeaveWorker()) return; setSelectedWorker(name); setTab('overview'); setDetailOpen(true); };
  const closeWorker = () => { if(canLeaveWorker()){setDetailOpen(false);setProfileDraft(selectedSavedProfile?{...selectedSavedProfile}:emptyProfile(selectedWorker));setQualificationDraft(emptyQualification(selectedWorker));setHealthDraft(emptyHealth(selectedWorker));setDocTitle('');} };
  const navNames = visibleWorkers.includes(selectedWorker)?visibleWorkers:ledgerNames;
  const navIndex = navNames.indexOf(selectedWorker);
  const yearsSince = (date?:string|null) => { if(!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date>todayKey || !Number.isFinite(Date.parse(date)))return '－'; const years=Number(todayKey.slice(0,4))-Number(date.slice(0,4))-(todayKey.slice(5)<date.slice(5)?1:0);return String(years); };
  const personalHealth = healthKinds.map(kind=>({kind,row:latestHealth(selectedWorker,kind)})).filter(x=>!!x.row);
  const personalWarnings = [...selectedQualifications.filter(q=>['期限切れ','60日以内','期限要確認'].includes(status(q.expiry_date))).map(q=>({label:q.qualification_name, value:status(q.expiry_date),target:'qualification' as const})),...personalHealth.filter(x=>['期限切れ','60日以内','期限要確認'].includes(status(x.row?.next_due_date))).map(x=>({label:x.kind,value:status(x.row?.next_due_date),target:'health' as const}))];
  const badge = (value: string) => <span className={`inline-block rounded-lg px-2 py-1 text-xs font-bold whitespace-nowrap ${value==='期限切れ'?'bg-rose-100 text-rose-800':value==='60日以内'||value==='期限要確認'?'bg-amber-100 text-amber-800':value==='有効'?'bg-emerald-100 text-emerald-800':'bg-slate-100 text-slate-700'}`}>{value}</span>;
  const dashboardItems = [
    {label:'在籍作業員', rows:activeNames.map(name=>({name,detail:'基本情報',target:'profile' as const}))},
    {label:'台帳未登録', rows:activeNames.filter(name=>!hasRegisteredProfile(name)).map(name=>({name,detail:'基本情報未登録',target:'profile' as const}))},
    {label:'資格期限切れ', rows:qualifications.filter(q=>activeNames.some(n=>sameQualificationWorker(q.worker_name, n))&&status(q.expiry_date)==='期限切れ').map(q=>({name:activeNames.find(n=>sameQualificationWorker(q.worker_name, n))!,detail:q.qualification_name+' / '+q.expiry_date,target:'qualification' as const}))},
    {label:'資格更新間近', rows:qualifications.filter(q=>activeNames.some(n=>sameQualificationWorker(q.worker_name, n))&&status(q.expiry_date)==='60日以内').map(q=>({name:activeNames.find(n=>sameQualificationWorker(q.worker_name, n))!,detail:q.qualification_name+' / '+q.expiry_date,target:'qualification' as const}))},
    {label:'健診記録なし', rows:activeNames.filter(name=>!healthChecks.some(h=>sameWorker(h.worker_name, name))).map(name=>({name,detail:'受診記録未登録',target:'health' as const}))},
    {label:'健診期限確認', rows:activeNames.flatMap(name=>healthKinds.flatMap(kind=>{const h=latestHealth(name,kind);return h&&['期限切れ','60日以内'].includes(status(h.next_due_date))?[{name,detail:kind+' / '+h.next_due_date,target:'health' as const}]:[]}))},
  ];
  const matrixNames = qualificationNames.filter(n=>n.includes(qualificationSearch.trim()));
  const exportMatrix = () => {
    const rows = [['作業員',...matrixNames],...activeNames.map(name=>[name,...matrixNames.map(q=>qStatus(name,q))])];
    const csv = '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='資格保有者一覧.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };

  const login = () => {
    if (password !== ADMIN_PASSWORD) {
      alert('パスワードが違います。');
      return;
    }
    sessionStorage.setItem('yamato-admin-auth', 'admin');
    sessionStorage.setItem('yamato-admin-token', password);
    setIsAuthed(true);
  };

  const saveProfile = async () => {
    if (!sameWorker(selectedWorker, selectedWorker)) return alert('前後の空白を除くと同じ作業員名が複数あります。マスタの確認が必要です。');
    const matchingProfiles = profiles.filter(x => sameWorker(x.worker_name, selectedWorker));
    if (matchingProfiles.length > 1 || matchingProfiles.some(x => x.worker_name !== trimWorkerName(x.worker_name))) {
      return alert('表記の異なる台帳データがあるため、重複防止のため保存を停止しました。管理者にご確認ください。');
    }
    try {
      setSaving(true);
      const result = await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'saveProfile', data: profileDraft }) });
      const savedRow = Array.isArray(result?.rows) ? result.rows[0] : null;

      // 保存直後にも「登録済み」と分かるよう、Supabaseが返した保存済み行を即時反映する。
      // その後あらためて全データを再取得し、サーバー上の状態と同期する。
      if (savedRow?.worker_name) {
        setProfiles((prev) => [
          ...prev.filter((x) => x.worker_name !== savedRow.worker_name),
          savedRow
        ]);
        setProfileDraft({ ...savedRow });
      }

      await loadAll();
      setEditor('');
      alert('作業員台帳を保存しました。');
    } catch (e: any) { alert(e?.message || '保存に失敗しました。'); }
    finally { setSaving(false); }
  };

  const saveQualification = async () => {
    // マスタ側の表記をそのまま保存キーに使用。trim() は空欄判定だけに使う。
    const workerName = String(selectedWorker || '');
    const qualificationName = String(qualificationDraft.qualification_name || '').trim();
    if (!workerName.trim()) return alert('作業員を選択してください。');
    if (!sameQualificationWorker(workerName, workerName)) return alert('同じ表記の作業員名が複数あります。マスタの確認が必要です。');
    if (!qualificationName) return alert('資格名を入力してください。');
    if (saving) return;

    try {
      setSaving(true);
      setError('');
      // 編集中のみIDを送る。新規追加と既存レコードの更新を明確に分離する。
      const editingId = String(qualificationDraft.id || '').trim();
      const payload = { ...qualificationDraft, id: editingId || undefined, worker_name: workerName, qualification_name: qualificationName };
      const result = await api('/api/worker-ledger', {
        method: 'POST',
        body: JSON.stringify({ action: 'saveQualification', data: payload })
      });

      // APIがHTTP 200を返しても、DBの保存結果が空なら登録完了とはしない。
      const savedRow = Array.isArray(result?.rows) ? result.rows[0] as Qualification | undefined : undefined;
      if (!savedRow?.id || normalizeWorkerName(savedRow.worker_name) !== normalizeWorkerName(workerName) || savedRow.qualification_name !== qualificationName) {
        throw new Error('保存先から登録済みの資格情報を確認できませんでした。入力内容は残しています。');
      }

      // 最新のデータを再取得して、今回の資格IDが実際に一覧へ反映されたか確認する。
      const latest = await api('/api/worker-ledger');
      if (!Array.isArray(latest?.qualifications)) {
        throw new Error('資格一覧を読み取れませんでした。入力内容は残しています。');
      }
      const confirmed = latest.qualifications.some((row: Qualification) => String(row.id || '') === String(savedRow.id) && normalizeWorkerName(row.worker_name) === normalizeWorkerName(workerName) && row.qualification_name === qualificationName);
      if (!confirmed) {
        throw new Error('保存結果を一覧で確認できませんでした。再度追加すると重複する可能性があるため、先に「更新」で登録状況をご確認ください。');
      }

      // 確認できた行だけ既存一覧に反映。ほかの作業員・資格は削除しない。
      setQualifications((prev) => [
        ...prev.filter((row) => String(row.id || '') !== String(savedRow.id)),
        savedRow
      ]);
      setQualificationDraft(emptyQualification(workerName));
      setEditor('');
      alert(editingId ? '資格・講習を更新しました。' : '資格・講習を新規登録しました。');
    } catch (e: any) {
      const message = e?.message || '資格・講習の登録に失敗しました。';
      setError(message);
      alert(message);
    } finally {
      setSaving(false);
    }
  };

  const saveHealth = async () => {
    if (saving) return;
    if (!healthDraft.exam_date) return alert('受診日を入力してください。');
    if (!sameWorker(selectedWorker, selectedWorker) || !sameWorker(healthDraft.worker_name, selectedWorker)) {
      return alert('作業員名を一意に確認できません。マスタの確認が必要です。');
    }
    try {
      setSaving(true);
      const result = await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'saveHealth', data: healthDraft }) });
      const saved = Array.isArray(result?.rows) ? result.rows[0] as HealthCheck | undefined : undefined;
      if (!saved?.id || !sameWorker(saved.worker_name, selectedWorker) || saved.exam_date !== healthDraft.exam_date) {
        throw new Error('保存結果を確認できませんでした。重複防止のため再登録の前に「更新」で確認してください。入力内容は残しています。');
      }
      // 保存済みIDを保持するため、確認失敗後の再操作でも新規登録を繰り返さない。
      setHealthDraft({ ...healthDraft, id: saved.id });
      setHealthChecks(prev => [...prev.filter(x => x.id !== saved.id), saved]);
      const latest = await api('/api/worker-ledger').catch(() => null);
      if (!Array.isArray(latest?.healthChecks) || !latest.healthChecks.some((x: HealthCheck) => x.id === saved.id && sameWorker(x.worker_name, selectedWorker))) {
        throw new Error('保存応答は確認できましたが、再取得で確認できませんでした。再登録せず「更新」で確認してください。');
      }
      setHealthChecks(latest.healthChecks);
      setHealthDraft(emptyHealth(selectedWorker));
      setEditor('');
      alert('健康診断を保存しました。');
    } catch (e: any) { alert(e?.message || '保存に失敗しました。再登録前に「更新」で確認してください。'); }
    finally { setSaving(false); }
  };

  const deleteQualification = async (id?: string) => {
    if (!id || !confirm('この資格を削除しますか？')) return;
    await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'deleteQualification', id }) });
    await loadAll();
  };

  const deleteHealth = async (id?: string) => {
    if (!id || !confirm('この健康診断履歴を削除しますか？')) return;
    await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'deleteHealth', id }) });
    await loadAll();
  };

  const openDocument = async (doc: WorkerDocument) => {
    try {
      const data = await api(`/api/worker-ledger/file?path=${encodeURIComponent(doc.file_path)}`);
      if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (e: any) { alert(e?.message || 'ファイルを開けませんでした。'); }
  };

  const deleteDocument = async (doc: WorkerDocument) => {
    if (!confirm('この書類を削除しますか？')) return;
    try {
      await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'deleteDocument', id: doc.id, file_path: doc.file_path }) });
      await loadAll();
    } catch (e: any) { alert(e?.message || '削除に失敗しました。'); }
  };

  const renameDocument = async (doc: WorkerDocument) => {
    const currentTitle = String(doc.title || '書類');
    const nextTitleRaw = window.prompt('表示名を変更してください。', currentTitle);
    if (nextTitleRaw == null) return;
    const nextTitle = nextTitleRaw.trim();
    if (!nextTitle) return alert('表示名を入力してください。');
    if (nextTitle === currentTitle) return;
    try {
      await api('/api/worker-ledger', {
        method: 'POST',
        body: JSON.stringify({ action: 'renameDocument', id: doc.id, title: nextTitle })
      });
      await loadAll();
    } catch (e: any) {
      alert(e?.message || '表示名の変更に失敗しました。');
    }
  };

  const previewQualificationExcel = async (file: File) => {
    try {
      setExcelImportLoading(true);
      setExcelImportPreview(null);
      const form = new FormData();
      form.append('file', file);
      form.append('workers', JSON.stringify(workerNames));
      const data = await api('/api/worker-ledger/excel-import', { method: 'POST', body: form });
      setExcelImportPreview(data as ExcelImportPreview);
    } catch (e: any) {
      alert(e?.message || 'Excelの読み取りに失敗しました。');
    } finally {
      setExcelImportLoading(false);
    }
  };

  const commitQualificationExcel = async () => {
    if (!excelImportPreview || excelImportPreview.summary.newCount === 0) return;
    if (!confirm(`新規 ${excelImportPreview.summary.newCount}件の資格情報を登録しますか？\n既存の資格情報は変更・削除しません。`)) return;
    try {
      setExcelImportLoading(true);
      const data = await api('/api/worker-ledger/excel-import', {
        method: 'PUT',
        body: JSON.stringify({ rows: excelImportPreview.rows })
      });
      await loadAll();
      setExcelImportPreview(null);
      alert(`Excel取込が完了しました。\n新規登録：${Number(data?.inserted || 0)}件\n重複等でスキップ：${Number(data?.skipped || 0)}件`);
    } catch (e: any) {
      alert(e?.message || 'Excelの登録に失敗しました。');
    } finally {
      setExcelImportLoading(false);
    }
  };

  const previewRosterExcel = async (file: File) => {
    try {
      setRosterImportLoading(true);
      setRosterImportPreview(null);
      const form = new FormData();
      form.append('file', file);
      form.append('workers', JSON.stringify(workerNames));
      const data = await api('/api/worker-ledger/roster-import', { method: 'POST', body: form });
      setRosterImportPreview(data as RosterImportPreview);
    } catch (e: any) {
      alert(e?.message || '作業員名簿Excelの読み取りに失敗しました。');
    } finally {
      setRosterImportLoading(false);
    }
  };

  const commitRosterExcel = async () => {
    if (!rosterImportPreview || rosterImportPreview.summary.matched === 0) return;
    const s = rosterImportPreview.summary;
    if (!confirm(`作業員名簿を取り込みますか？

対象：${s.matched}名
台帳新規：${s.newProfiles}名
空欄への追記：${s.fillProfiles}名
健康診断：${s.newHealth}件
資格・講習：${s.newQualifications}件

※すでに入力済みの台帳内容は上書きしません。`)) return;
    try {
      setRosterImportLoading(true);
      const result = await api('/api/worker-ledger/roster-import', {
        method: 'PUT',
        body: JSON.stringify({ rows: rosterImportPreview.rows })
      });
      await loadAll();
      setRosterImportPreview(null);
      alert(`作業員名簿の取込が完了しました。
台帳：${Number(result?.profiles || 0)}名
健康診断：${Number(result?.healthChecks || 0)}件
資格・講習：${Number(result?.qualifications || 0)}件`);
    } catch (e: any) {
      alert(e?.message || '作業員名簿の登録に失敗しました。');
    } finally {
      setRosterImportLoading(false);
    }
  };


  const matchQualificationPackWorker = (sourceWorker: string) => {
    const src = normalizeWorkerName(sourceWorker);
    if (!src) return '';
    const exact = workerNames.filter((name) => normalizeWorkerName(name) === src);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return '';

    // 作業員台帳へ正式氏名を登録済みの場合だけ、略称マスタとの安全な紐付けを許可する。
    // 例: マスタ「サントソ」／正式氏名「ハディ サントソ」／資格証Excel「ハディ サントソ」。
    const profileMatches = profiles.filter((profile) => {
      const masterName = String(profile?.worker_name || '');
      if (!workerNames.some(name => sameWorker(masterName, name) && sameQualificationWorker(name, name))) return false;
      const full = normalizeWorkerName(profile?.full_name || '');
      return !!full && full === src;
    });
    return profileMatches.length === 1 ? (workerNames.find(name => sameWorker(profileMatches[0].worker_name, name)) || '') : '';
  };

  const previewQualificationPackFile = async (file: File) => {
    try {
      setQualificationPackLoading(true);
      setQualificationPackProgress('取込パックを確認しています…');
      const { manifest } = await parseStoredZip(file);
      const qualificationDocs = documents.filter((doc) => doc.document_type === 'qualification');
      const rows: QualificationPackPreviewRow[] = manifest.entries.map((entry) => {
        const workerName = matchQualificationPackWorker(entry.sourceWorker);
        if (!workerName) return { ...entry, worker_name: '', status: 'unmatched' as const, reason: '現在の作業員マスタと一致しません。' };
        const title = String(entry.title || '').trim() || `資格証：${entry.sourceSheet} #${entry.imageIndex}`;
        const legacyTitle = `資格証Excel：${entry.sourceSheet} #${entry.imageIndex}`;
        const workerDocs = qualificationDocs.filter((doc) => sameQualificationWorker(doc.worker_name, workerName));
        const exactDoc = workerDocs.find((doc) => String(doc.title || '') === title);
        if (exactDoc) return { ...entry, title, worker_name: workerName, status: 'duplicate' as const, existingDocumentId: exactDoc.id, reason: '同じ資格証名で登録済みです。' };
        const legacyDoc = workerDocs.find((doc) => String(doc.title || '') === legacyTitle);
        if (legacyDoc) return { ...entry, title, worker_name: workerName, status: 'rename' as const, existingDocumentId: legacyDoc.id, reason: '登録済み画像の表示名をExcelの資格証名へ更新します。' };
        return { ...entry, title, worker_name: workerName, status: 'new' as const, reason: '' };
      });
      const matchedWorkers = new Set(rows.filter((row) => row.worker_name).map((row) => row.worker_name)).size;
      setQualificationPackFile(file);
      setQualificationPackPreview({
        fileName: file.name,
        sourceFile: manifest.sourceFile || '',
        rows,
        summary: {
          total: rows.length,
          matchedWorkers,
          newCount: rows.filter((r) => r.status === 'new').length,
          renameCount: rows.filter((r) => r.status === 'rename').length,
          duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
          unmatchedCount: rows.filter((r) => r.status === 'unmatched').length
        }
      });
      setQualificationPackProgress('');
    } catch (e: any) {
      setQualificationPackFile(null);
      setQualificationPackPreview(null);
      setQualificationPackProgress('');
      alert(e?.message || '資格証取込パックを読み取れませんでした。');
    } finally {
      setQualificationPackLoading(false);
    }
  };

  const commitQualificationPack = async () => {
    if (!qualificationPackFile || !qualificationPackPreview) return;
    const newTargets = qualificationPackPreview.rows.filter((row) => row.status === 'new' && row.worker_name);
    const renameTargets = qualificationPackPreview.rows.filter((row) => row.status === 'rename' && row.worker_name && row.existingDocumentId);
    if (newTargets.length === 0 && renameTargets.length === 0) return alert('新しく登録・名称更新する資格証がありません。');
    if (!confirm(`資格証を反映しますか？\n新規画像：${newTargets.length}枚\n登録済み画像の名称更新：${renameTargets.length}枚\n\n現在の作業員マスタに一致した人だけ対象です。`)) return;
    try {
      setQualificationPackLoading(true);
      const { readEntry } = await parseStoredZip(qualificationPackFile);
      let done = 0;
      let renamed = 0;
      for (const row of renameTargets) {
        setQualificationPackProgress(`名称更新中 ${renamed + 1} / ${renameTargets.length}枚`);
        await api('/api/worker-ledger', { method: 'POST', body: JSON.stringify({ action: 'renameDocument', id: row.existingDocumentId, title: row.title }) });
        renamed += 1;
      }
      const queue = [...newTargets];
      const uploadOne = async () => {
        while (queue.length > 0) {
          const row = queue.shift();
          if (!row) return;
          const bytes = readEntry(row.file);
          const form = new FormData();
          const fileName = `${row.worker_name}_${String(row.sourceSheet || '資格証').replace(/[\/:*?"<>|]/g, '_')}_${row.imageIndex}.jpg`;
          form.append('file', new File([bytes], fileName, { type: 'image/jpeg' }));
          form.append('workerName', row.worker_name);
          form.append('documentType', 'qualification');
          form.append('title', row.title);
          await api('/api/worker-ledger/upload', { method: 'POST', body: form });
          done += 1;
          setQualificationPackProgress(`登録中 ${done} / ${newTargets.length}枚`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, newTargets.length) }, () => uploadOne()));
      await loadAll();
      setQualificationPackFile(null);
      setQualificationPackPreview(null);
      setQualificationPackProgress('');
      alert(`資格証の反映が完了しました。\n新規画像：${done}枚\n名称更新：${renamed}枚`);
    } catch (e: any) {
      alert(e?.message || '資格証画像の登録に失敗しました。途中まで登録されている場合があります。もう一度取込パックを確認すると登録済みは除外されます。');
    } finally {
      setQualificationPackLoading(false);
      setQualificationPackProgress('');
    }
  };

  const togglePrintWorker = (name: string) => {
    setPrintSelectedWorkers((prev) => prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]);
  };

  const downloadSelectedRoster = async () => {
    if (printSelectedWorkers.length === 0) return alert('名簿に載せる作業員を1名以上チェックしてください。');
    try {
      // 出力直前に最新の保存データを再取得。GETのみで保存済みデータを変更しない。
      const latest = await api('/api/worker-ledger');
      if (printSelectedWorkers.some(name => !sameQualificationWorker(name, name))) throw new Error('表記が重複する作業員がいるため、誤出力防止のため停止しました。');
      // 名簿側の既存照合より先に、台帳と同じ本人判定で対象行を限定する。
      const selectedProfiles = (Array.isArray(latest?.profiles) ? latest.profiles : []) as WorkerProfile[];
      if (printSelectedWorkers.some(name => selectedProfiles.filter(x => sameWorker(x.worker_name, name)).length > 1)) throw new Error('同じ作業員の台帳が複数あるため、名簿出力を停止しました。');
      await exportWorkerRoster(printSelectedWorkers, {
        profiles: selectedProfiles.filter(x => printSelectedWorkers.some(name => sameWorker(x.worker_name, name))),
        qualifications: (Array.isArray(latest?.qualifications) ? latest.qualifications : []).filter((x: Qualification) => printSelectedWorkers.some(name => sameQualificationWorker(x.worker_name, name))),
        healthChecks: (Array.isArray(latest?.healthChecks) ? latest.healthChecks : []).filter((x: HealthCheck) => printSelectedWorkers.some(name => sameWorker(x.worker_name, name)))
      });
    } catch (e: any) {
      alert(e?.message || '名簿のExcel書き出しに失敗しました。');
    }
  };

  const printSelectedQualificationDocuments = async () => {
    if (printSelectedWorkers.length === 0) return alert('印刷する作業員を1人以上チェックしてください。');
    const docs = documents.filter((doc) => doc.document_type === 'qualification' && printSelectedWorkers.some(name => sameWorker(doc.worker_name, name)));
    if (docs.length === 0) return alert('選択した作業員に資格証画像が登録されていません。');

    const printWindow = window.open('', '_blank');
    if (!printWindow) return alert('印刷画面を開けませんでした。ブラウザのポップアップを許可してください。');
    printWindow.document.write('<html><body style="font-family:sans-serif;padding:24px">資格証を準備しています…</body></html>');
    try {
      const withUrls = await Promise.all(docs.map(async (doc) => {
        const data = await api(`/api/worker-ledger/file?path=${encodeURIComponent(doc.file_path)}`);
        return { ...doc, signedUrl: data?.signedUrl || '' };
      }));
      const sections = printSelectedWorkers.map((worker) => {
        const workerDocs = withUrls.filter((doc) => sameWorker(doc.worker_name, worker) && doc.signedUrl);
        if (workerDocs.length === 0) return '';
        return `<section class="worker"><h1>${escapeHtml(worker)}　資格証</h1><div class="cards">${workerDocs.map((doc) => `<figure><img src="${escapeHtml(doc.signedUrl)}" alt="${escapeHtml(doc.title || '資格証')}"/><figcaption>${escapeHtml(doc.title || '資格証')}</figcaption></figure>`).join('')}</div></section>`;
      }).join('');
      printWindow.document.open();
      printWindow.document.write(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>資格証 印刷</title><style>
        @page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP",sans-serif;color:#111}.worker{break-after:page}.worker:last-child{break-after:auto}h1{font-size:16pt;margin:0 0 6mm;border-bottom:1px solid #999;padding-bottom:2mm}.cards{display:grid;grid-template-columns:1fr 1fr;gap:7mm 5mm;align-items:start}figure{margin:0;break-inside:avoid;text-align:center}img{display:block;max-width:92mm;max-height:118mm;width:auto;height:auto;object-fit:contain;margin:0 auto;border:1px solid #ddd}figcaption{font-size:8pt;color:#555;margin-top:2mm}@media print{button{display:none}}
      </style></head><body>${sections}<script>window.addEventListener('load',()=>{const imgs=[...document.images];Promise.all(imgs.map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r}))).then(()=>setTimeout(()=>window.print(),300));});<\/script></body></html>`);
      printWindow.document.close();
    } catch (e: any) {
      printWindow.close();
      alert(e?.message || '資格証の印刷準備に失敗しました。');
    }
  };

  const previewHealthPackFile = async (file: File) => {
    try {
      setHealthPackLoading(true);
      setHealthPackProgress('健康診断書取込パックを確認しています…');
      const { manifest } = await parseHealthStoredZip(file);
      const healthDocs = documents.filter((doc) => doc.document_type === 'health');
      const rows: HealthPackPreviewRow[] = manifest.entries.map((entry) => {
        const workerName = matchQualificationPackWorker(entry.sourceWorker);
        if (!workerName) return { ...entry, worker_name: '', status: 'unmatched' as const, reason: '現在の作業員マスタと一致しません。' };
        const marker = `取込キー：${entry.sourceKey}`;
        const recordExists = healthChecks.some((h) => sameQualificationWorker(h.worker_name, workerName) && String(h.notes || '').includes(marker));
        const documentExists = healthDocs.some((doc) => sameQualificationWorker(doc.worker_name, workerName) && String(doc.title || '') === String(entry.title || ''));
        const duplicate = recordExists && documentExists;
        return { ...entry, worker_name: workerName, recordExists, documentExists, status: duplicate ? 'duplicate' as const : 'new' as const, reason: duplicate ? '健診記録・健診書とも登録済みです。' : '' };
      });
      setHealthPackFile(file);
      setHealthPackPreview({
        fileName: file.name,
        rows,
        summary: {
          total: rows.length,
          matchedWorkers: new Set(rows.filter((r) => r.worker_name).map((r) => r.worker_name)).size,
          newCount: rows.filter((r) => r.status === 'new').length,
          duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
          unmatchedCount: rows.filter((r) => r.status === 'unmatched').length
        }
      });
      setHealthPackProgress('');
    } catch (e: any) {
      setHealthPackFile(null);
      setHealthPackPreview(null);
      setHealthPackProgress('');
      alert(e?.message || '健康診断書取込パックを読み取れませんでした。');
    } finally {
      setHealthPackLoading(false);
    }
  };

  const commitHealthPack = async () => {
    if (!healthPackFile || !healthPackPreview) return;
    const targets = healthPackPreview.rows.filter((row) => row.status === 'new' && row.worker_name);
    if (targets.length === 0) return alert('新しく登録する健康診断書がありません。');
    if (!confirm(`健康診断を一括登録しますか？\n対象：${new Set(targets.map((x)=>x.worker_name)).size}名\n健診書：${targets.length}枚\n\n現在の作業員マスタに一致した人だけ登録します。`)) return;
    try {
      setHealthPackLoading(true);
      const { readEntry } = await parseHealthStoredZip(healthPackFile);
      let done = 0;
      for (const row of targets) {
        setHealthPackProgress(`登録中 ${done + 1} / ${targets.length}件`);
        const noteMarker = `取込キー：${row.sourceKey}`;
        if (!row.recordExists) {
          const genericSameDate = row.examType === '一般健康診断'
            ? healthChecks.find((h) => sameQualificationWorker(h.worker_name, row.worker_name) && h.exam_date === row.examDate && !String(h.notes || '').includes('健診種類：'))
            : undefined;
          const structuredNotes = [
            `健診種類：${row.examType}`,
            `医療機関：${row.hospital}`,
            `資料：${row.sourcePdf} ${row.page}ページ`,
            noteMarker,
            genericSameDate?.notes ? String(genericSameDate.notes).trim() : ''
          ].filter(Boolean).join('\n');
          await api('/api/worker-ledger', {
            method: 'POST',
            body: JSON.stringify({ action: 'saveHealth', data: {
              ...(genericSameDate || {}),
              worker_name: row.worker_name,
              exam_date: row.examDate,
              notes: structuredNotes
            } })
          });
        }
        if (!row.documentExists) {
          const bytes = readEntry(row.file);
          const form = new FormData();
          const fileName = `${row.worker_name}_${row.examDate}_${row.examType}.jpg`.replace(/[\/:*?"<>|]/g, '_');
          form.append('file', new File([bytes], fileName, { type: 'image/jpeg' }));
          form.append('workerName', row.worker_name);
          form.append('documentType', 'health');
          form.append('title', row.title);
          await api('/api/worker-ledger/upload', { method: 'POST', body: form });
        }
        done += 1;
      }
      await loadAll();
      setHealthPackFile(null);
      setHealthPackPreview(null);
      setHealthPackProgress('');
      alert(`健康診断の一括登録が完了しました。\n${done}件を確認しました。`);
    } catch (e: any) {
      alert(e?.message || '健康診断書の一括登録に失敗しました。途中まで登録済みの場合は、もう一度同じパックを選ぶと登録済み分を除外して続行できます。');
    } finally {
      setHealthPackLoading(false);
      setHealthPackProgress('');
    }
  };

  const printSelectedHealthDocuments = async () => {
    if (printSelectedWorkers.length === 0) return alert('印刷する作業員を1人以上チェックしてください。');
    const docs = documents.filter((doc) => doc.document_type === 'health' && printSelectedWorkers.some(name => sameWorker(doc.worker_name, name)));
    if (docs.length === 0) return alert('選択した作業員に健康診断書が登録されていません。');
    const printWindow = window.open('', '_blank');
    if (!printWindow) return alert('印刷画面を開けませんでした。ブラウザのポップアップを許可してください。');
    printWindow.document.write('<html><body style="font-family:sans-serif;padding:24px">健康診断書を準備しています…</body></html>');
    try {
      const withUrls = await Promise.all(docs.map(async (doc) => {
        const data = await api(`/api/worker-ledger/file?path=${encodeURIComponent(doc.file_path)}`);
        return { ...doc, signedUrl: data?.signedUrl || '' };
      }));
      const sections = printSelectedWorkers.map((worker) => {
        const workerDocs = withUrls.filter((doc) => sameWorker(doc.worker_name, worker) && doc.signedUrl);
        if (workerDocs.length === 0) return '';
        return `<section class="worker"><h1>${escapeHtml(worker)}　健康診断書</h1>${workerDocs.map((doc) => `<figure><img src="${escapeHtml(doc.signedUrl)}" alt="${escapeHtml(doc.title || '健康診断書')}"/><figcaption>${escapeHtml(doc.title || '健康診断書')}</figcaption></figure>`).join('')}</section>`;
      }).join('');
      printWindow.document.open();
      printWindow.document.write(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>健康診断書 印刷</title><style>@page{size:A4 portrait;margin:8mm}*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP",sans-serif}.worker{break-after:page}.worker:last-child{break-after:auto}h1{font-size:15pt;margin:0 0 4mm;border-bottom:1px solid #999;padding-bottom:2mm}figure{margin:0 0 5mm;break-inside:avoid;text-align:center}img{display:block;max-width:194mm;max-height:270mm;width:auto;height:auto;object-fit:contain;margin:0 auto}figcaption{font-size:8pt;color:#555;margin-top:2mm}</style></head><body>${sections}<script>window.addEventListener('load',()=>{const imgs=[...document.images];Promise.all(imgs.map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r}))).then(()=>setTimeout(()=>window.print(),300));});<\/script></body></html>`);
      printWindow.document.close();
    } catch (e: any) {
      printWindow.close();
      alert(e?.message || '健康診断書の印刷準備に失敗しました。');
    }
  };

  const printBasicProfile = () => {
    const p = profileFor(selectedWorker) || profileDraft;
    const w = window.open('', '_blank');
    if (!w) return alert('印刷画面を開けませんでした。');
    const rows = [
      ['作業員名', selectedWorker], ['正式氏名', p?.full_name || ''], ['社員番号', p?.employee_no || ''],
      ['雇用区分', p?.employment_type || ''], ['入社日', p?.hire_date || ''], ['生年月日', p?.birth_date || ''],
      ['血液型', p?.blood_type || ''], ['住所', p?.address || ''], ['緊急連絡先', p?.emergency_contact || ''], ['備考', p?.notes || '']
    ];
    w.document.write(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${escapeHtml(selectedWorker)} 基本情報</title><style>@page{size:A4 portrait;margin:15mm}body{font-family:sans-serif}h1{font-size:20px;border-bottom:2px solid #222;padding-bottom:8px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #aaa;padding:10px;text-align:left;vertical-align:top}th{width:28%;background:#f3f4f6}</style></head><body><h1>${escapeHtml(selectedWorker)}　基本情報</h1><table>${rows.map(([k,v])=>`<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('')}</table><script>window.onload=()=>window.print();<\/script></body></html>`);
    w.document.close();
  };

  const exportBasicProfileCsv = () => {
    const p = profileFor(selectedWorker) || profileDraft;
    const rows = [
      ['作業員名', selectedWorker], ['正式氏名', p?.full_name || ''], ['社員番号', p?.employee_no || ''], ['雇用区分', p?.employment_type || ''],
      ['入社日', p?.hire_date || ''], ['生年月日', p?.birth_date || ''], ['血液型', p?.blood_type || ''], ['住所', p?.address || ''], ['緊急連絡先', p?.emergency_contact || ''], ['備考', p?.notes || '']
    ];
    const csv = '\uFEFF' + rows.map((r)=>r.map((v)=>`"${String(v ?? '').replace(/"/g,'""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})); a.download = `${selectedWorker}_基本情報.csv`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };

  const uploadDocument = async (file: File, forcedType?: string, forcedTitle?: string) => {
    if (!sameWorker(selectedWorker, selectedWorker)) return alert('作業員名を一意に確認できません。マスタの確認が必要です。');
    try {
      setUploading(true);
      const prepared = await compressImage(file);
      if (prepared.size > 10 * 1024 * 1024) throw new Error('圧縮後も10MBを超えています。PDFは10MB以下にしてください。');
      const form = new FormData();
      form.append('file', prepared);
      form.append('workerName', selectedWorker);
      form.append('documentType', forcedType || docType);
      form.append('title', forcedTitle || docTitle || file.name);
      await api('/api/worker-ledger/upload', { method: 'POST', body: form });
      setDocTitle('');
      setEditor('');
      await loadAll();
    } catch (e: any) { alert(e?.message || 'アップロードに失敗しました。'); }
    finally { setUploading(false); }
  };

  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans">
        <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 shadow-xl p-8 space-y-5">
          <div className="text-center"><div className="text-5xl">👷</div><h1 className="mt-3 text-2xl font-black text-slate-900">作業員台帳・資格管理</h1><p className="mt-1 text-sm text-slate-500">管理者専用</p></div>
          <input type="password" value={password} onChange={(e)=>setPassword(e.target.value)} onKeyDown={(e)=>e.key==='Enter'&&login()} placeholder="管理者パスワード" className="w-full rounded-2xl border-2 border-slate-200 p-4 text-center font-bold text-lg" />
          <button onClick={login} className="w-full rounded-2xl bg-slate-900 text-white py-4 font-black">ログイン</button>
          <a href="/admin" className="block text-center text-sm font-bold text-blue-600 hover:underline">← 管理画面へ戻る</a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 p-3 md:p-6 font-sans text-slate-800">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <header className="rounded-3xl bg-white border border-slate-200 shadow-sm px-5 md:px-7 py-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div><div className="text-xs font-black text-blue-600">株式会社大和</div><h1 className="text-xl md:text-2xl font-bold text-slate-950 mt-1">👷 作業員台帳・資格管理</h1><p className="text-sm text-slate-500 mt-1">既存の作業員マスタと連動し、資格・健康診断・書類を個人別に管理します。</p></div>
          <div className="flex gap-2"><button onClick={loadAll} className="rounded-xl bg-blue-50 text-blue-700 px-4 py-2.5 font-black">🔄 更新</button><a href="/admin" className="rounded-xl bg-slate-900 text-white px-4 py-2.5 font-black">← 管理画面</a></div>
        </header>

        {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 text-rose-800 p-4 font-bold">⚠️ {error}<div className="text-xs mt-1 font-medium">初回はSupabase用の追加SQLを実行してから使用してください。</div></div>}

        {ambiguousWorkers.length > 0 && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">前後の空白を除くと同じ名前の作業員が複数います。誤表示防止のため該当者の照合を停止しています。マスタを確認してください。</div>}
        <nav className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2" aria-label="作業員管理メニュー">
          {([['dashboard','管理トップ','登録状況・要確認'],['ledger','作業員台帳','個人情報・登録編集'],['qualifications','資格・講習一覧','保有者を探す'],['health','健康診断一覧','受診日・期限'],['output','安全書類出力','名簿・証明書']] as const).map(([key,label,desc])=><button key={key} type="button" aria-pressed={section===key} onClick={()=>{if(key==='ledger'&&section==='ledger'&&detailOpen){closeWorker();return;}setSection(key);}} className={`rounded-xl border px-3 py-3 text-left transition ${section===key?'border-blue-700 bg-blue-700 text-white':'border-slate-200 bg-white text-slate-800 hover:bg-blue-50'}`}><div className="text-sm font-bold">{label}</div><div className={`text-xs mt-1 ${section===key?'text-blue-100':'text-slate-500'}`}>{desc}</div></button>)}
        </nav>
        {loading && <div className="p-4 text-center font-bold">読み込み中…</div>}
        {!loading && !error && section==='dashboard' && <section className="rounded-2xl border bg-white p-4 md:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-bold">管理トップ</h2><p className="text-sm text-slate-500 mt-1">確認したい項目を選択してください。</p></div><button onClick={()=>setSection('ledger')} className="rounded-lg bg-blue-700 text-white px-4 py-2 text-sm font-bold">作業員台帳を開く →</button></div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">{([['作業員',0,1],['資格・講習',2,3],['健康診断',4,5]] as const).map(([title,first,second])=><div key={title} className="rounded-xl border border-slate-200 overflow-hidden"><h3 className="bg-slate-50 px-4 py-3 font-bold border-b">{title}</h3><div className="divide-y">{[first,second].map(i=>{const item=dashboardItems[i];return <button key={item.label} onClick={()=>setOverviewFilter(item.label)} className={`w-full flex items-center justify-between gap-2 px-4 py-4 text-left ${overviewFilter===item.label?'bg-blue-50 ring-1 ring-inset ring-blue-500':'hover:bg-slate-50'}`}><span className="text-sm font-medium">{item.label}</span><span className={`text-2xl font-bold tabular-nums ${i===0||!item.rows.length?'text-slate-800':i===2?'text-rose-700':'text-amber-700'}`}>{item.rows.length}<span className="text-xs ml-1 font-normal">{[0,1,4].includes(i)?'人':'件'}　›</span></span></button>})}</div></div>)}</div>
          <div className="rounded-xl border border-slate-200 overflow-hidden"><h3 className="bg-slate-50 p-4 font-bold">{overviewFilter||'要確認事項'}</h3>{(overviewFilter?dashboardItems.filter(x=>x.label===overviewFilter):dashboardItems.slice(1)).map(item=><div key={item.label}>{!overviewFilter&&item.rows.length>0&&<h4 className="px-4 pt-3 text-sm font-bold text-slate-600">{item.label}</h4>}{item.rows.map((row,i)=><button key={i} onClick={()=>openWorker(row.name,row.target)} className="w-full border-b border-slate-100 px-4 py-3 flex flex-wrap justify-between gap-2 text-left hover:bg-blue-50"><strong>{row.name}</strong><span className="text-sm text-blue-700">{row.detail} →</span></button>)}</div>)}{!(overviewFilter?dashboardItems.find(x=>x.label===overviewFilter)?.rows.length:dashboardItems.slice(1).some(x=>x.rows.length>0))&&<p className="p-4 text-sm text-slate-500">対象なし</p>}</div><p className="text-xs text-slate-500">未登録は未取得・未受診を意味しません。</p>
        </section>}
        {!loading && !error && section==='qualifications' && <section className="rounded-2xl border bg-white p-4 md:p-6 space-y-4"><div><h2 className="text-xl font-bold">資格保有者一覧</h2><p className="text-sm text-slate-500 mt-1">資格名から作業員を探せます。</p></div><div className="flex flex-wrap items-center gap-2"><input value={qualificationSearch} onChange={e=>setQualificationSearch(e.target.value)} placeholder="資格名で検索" className="border border-slate-300 rounded-lg p-2 flex-1 min-w-0"/><button onClick={()=>setQualificationSearch('')} className="border rounded-lg px-3 py-2 text-sm">解除</button><button onClick={exportMatrix} className="bg-blue-700 text-white rounded-lg px-4 py-2 text-sm font-bold">CSV出力</button></div><div className="flex gap-2">{([['list','資格別一覧'],['matrix','全体比較表']] as const).map(([key,label])=><button key={key} aria-pressed={qualificationView===key} onClick={()=>setQualificationView(key)} className={`rounded-lg px-4 py-2 text-sm font-bold border ${qualificationView===key?'bg-blue-50 border-blue-600 text-blue-700':'bg-white'}`}>{label}</button>)}</div><div className="flex flex-wrap gap-2 items-center text-xs text-slate-500">{['有効','60日以内','期限切れ','期限未設定','期限要確認'].map(x=><span key={x}>{badge(x)}</span>)}<span>期限未設定は有効性を確認してください。</span></div>
          {qualificationView==='list'?<div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{matrixNames.map(q=>{const names=activeNames.filter(n=>qFor(n,q).length>0);return <details key={q} open={qualificationSearch.trim()?true:undefined} className="rounded-xl border border-slate-200 overflow-hidden"><summary className="cursor-pointer bg-slate-50 p-4 font-bold text-sm"><span>{q}</span><span className="float-right text-blue-700">{names.length}人</span></summary><div className="divide-y">{names.map(n=><button key={n} onClick={()=>openWorker(n,'qualification')} className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-blue-50"><span>{n}</span>{badge(qStatus(n,q))}</button>)}{!names.length&&<p className="p-3 text-sm text-slate-500">在籍者の登録なし</p>}</div></details>})}</div>:<div className="overflow-auto max-h-[65vh] border rounded-xl"><table className="text-sm w-full"><thead className="sticky top-0 z-20 bg-slate-100"><tr><th className="sticky left-0 z-30 bg-slate-100 p-3 text-left whitespace-nowrap">作業員</th>{matrixNames.map(q=><th key={q} className="p-3 min-w-[140px]">{q}<div className="text-xs text-slate-500">登録 {activeNames.filter(n=>qFor(n,q).length>0).length}人</div></th>)}</tr></thead><tbody className="divide-y">{activeNames.map(n=><tr key={n} className="hover:bg-blue-50"><th className="sticky left-0 z-10 bg-white border-r p-3 text-left whitespace-nowrap">{n}</th>{matrixNames.map(q=><td key={q} className="p-2 text-center"><button onClick={()=>openWorker(n,'qualification')} aria-label={`${n} ${q} ${qStatus(n,q)}`}>{qStatus(n,q)==='未登録'?<span className="text-slate-400">—</span>:badge(qStatus(n,q))}</button></td>)}</tr>)}</tbody></table></div>}{!matrixNames.length&&<p className="text-sm text-slate-500">該当する資格名がありません。</p>}</section>}
        {!loading && !error && section==='health' && <section className="rounded-2xl border bg-white p-4 md:p-6 space-y-4"><h2 className="text-xl font-bold">健康診断一覧</h2><div className="flex flex-wrap gap-2">{['',...healthKinds].map(k=><button key={k} onClick={()=>setHealthFilter(k)} aria-pressed={healthFilter===k} className={`rounded-lg border px-3 py-2 text-sm ${healthFilter===k?'bg-blue-50 border-blue-600 text-blue-700 font-bold':'bg-white'}`}>{k||'すべて'}</button>)}</div><p className="text-xs text-slate-500">各種類の最新記録です。未登録は未受診・対象外の判定ではありません。</p><div className="overflow-auto max-h-[65vh] border rounded-xl"><table className="w-full text-sm"><thead className="sticky top-0 z-20 bg-slate-100"><tr><th className="sticky left-0 z-30 bg-slate-100 p-3 text-left">作業員</th>{healthKinds.filter(k=>!healthFilter||k===healthFilter).map(k=><th key={k} className="p-3 min-w-[140px]">{k}</th>)}</tr></thead><tbody className="divide-y">{activeNames.map(n=><tr key={n} className="hover:bg-blue-50"><th className="sticky left-0 z-10 bg-white border-r p-3 text-left whitespace-nowrap">{n}</th>{healthKinds.filter(k=>!healthFilter||k===healthFilter).map(k=>{const h=latestHealth(n,k);return <td key={k} className="p-3 text-center"><button onClick={()=>openWorker(n,'health')}>{h?<><div className="font-bold">{fmtDate(h.exam_date)}</div><div className="text-xs text-slate-500 my-1">次回 {fmtDate(h.next_due_date)}</div>{badge(status(h.next_due_date))}</>:<span className="text-slate-400">未登録</span>}</button></td>})}</tr>)}</tbody></table></div></section>}
        {!loading && !error && section==='output' && <section className="rounded-2xl border bg-white p-4 space-y-4"><h2 className="text-lg font-black">安全書類出力</h2><p className="text-sm">作業員を選択して、必要な書類を出力します。</p><h3 className="font-bold border-b pb-2">STEP 1　作業員を選択</h3>{scopeButtons(outputScope, value=>{setOutputScope(value);setPrintSelectedWorkers([]);})}<p className="text-xs text-slate-500">退職者の書類が必要な場合は「退職済み」を選択してください。</p><div className="flex flex-wrap gap-2"><button onClick={()=>setPrintSelectedWorkers(outputNames)} className="border rounded-xl px-3 py-2">表示中の全員</button><button onClick={()=>setPrintSelectedWorkers([])} className="border rounded-xl px-3 py-2">解除</button><strong className="p-2">選択 {printSelectedWorkers.length}名</strong></div><div className="grid grid-cols-2 md:grid-cols-4 gap-2">{outputNames.map(n=><label key={n} className="border rounded-xl p-3"><input type="checkbox" checked={printSelectedWorkers.includes(n)} onChange={()=>togglePrintWorker(n)} className="mr-2"/>{n}{retiredNames.includes(n)&&<span className="ml-1 text-xs text-slate-500">（退職済み）</span>}</label>)}</div><h3 className="font-bold border-b pb-2 pt-3">STEP 2　書類を出力</h3><p className="text-xs text-slate-500">印刷画面からPDF保存も可能です。提出前に内容・個人情報を確認してください。</p><div className="flex flex-wrap gap-2">{([['作業員名簿Excel',downloadSelectedRoster],['資格証A4印刷',printSelectedQualificationDocuments],['健康診断書A4印刷',printSelectedHealthDocuments]] as const).map(([label,fn])=><button key={label} disabled={!printSelectedWorkers.length} onClick={()=>fn()} className="bg-blue-700 text-white rounded-xl px-4 py-3 font-bold disabled:opacity-40">{label}</button>)}</div></section>}
        <div hidden={section!=='ledger'} className="space-y-4">

        <div className="space-y-4">
          {!detailOpen && <section className="rounded-2xl bg-white border border-slate-200 p-4 md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">作業員一覧</h2><p className="text-sm text-slate-500 mt-1">作業員を選択すると個人の詳細ページが開きます。</p></div><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="名前で検索" aria-label="名前で検索" className="rounded-lg border border-slate-300 px-3 py-2.5 w-full sm:w-64"/></div>
            <div className="max-w-md">{scopeButtons(ledgerScope,value=>{setLedgerScope(value);setQuery('');})}</div>
            <p className="text-sm text-slate-500 mt-4 mb-2">表示 {visibleWorkers.length} 名</p>
            <div className="overflow-x-auto rounded-lg border"><table className="w-full min-w-[680px] text-sm text-left"><thead className="bg-slate-100 text-slate-600"><tr>{['氏名','雇用区分（台帳）','保有資格','最新健診日','登録状況','操作'].map(x=><th key={x} className="px-4 py-3 font-semibold">{x}</th>)}</tr></thead><tbody className="divide-y">{visibleWorkers.map(name=>{const p=profileFor(name);const info=summaryFor(name);return <tr key={name} className="hover:bg-blue-50"><td className="p-4"><button onClick={()=>showWorker(name)} className="font-bold text-blue-800 text-left">{p?.full_name||name}</button>{p?.full_name&&p.full_name!==name&&<div className="text-xs text-slate-500">{name}</div>}{retiredNames.includes(name)&&<div className="text-xs text-slate-500">退職済み</div>}</td><td className="p-4">{p?.employment_type||'－'}</td><td className="p-4">{info.qCount}件</td><td className="p-4 whitespace-nowrap">{info.healthDate?fmtDate(info.healthDate):'未登録'}</td><td className="p-4">{hasRegisteredProfile(name)?'登録済み':'未登録'}{info.warning&&!retiredNames.includes(name)&&<div className="text-amber-800 text-xs mt-1">資格期限確認</div>}</td><td className="p-4"><button onClick={()=>showWorker(name)} className="rounded-lg border border-blue-200 bg-white text-blue-700 px-3 py-2 whitespace-nowrap font-bold">詳細を見る ›</button></td></tr>})}</tbody></table>{!visibleWorkers.length&&<p className="p-6 text-center text-slate-500">該当する作業員がいません。</p>}</div>
          </section>}

          <main className="min-w-0" hidden={!detailOpen}>
            {!selectedWorker || !ledgerNames.includes(selectedWorker) ? <div className="rounded-3xl bg-white border p-10 text-center text-slate-400 font-bold">作業員を選択してください。</div> : (
              <div className="rounded-2xl bg-white border border-slate-200">
                <div className="sticky top-0 z-20 bg-white border-b border-slate-200 rounded-t-2xl">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3"><button onClick={closeWorker} disabled={busy} className="text-blue-700 font-bold text-sm px-2 py-2 disabled:opacity-40">‹ 作業員一覧へ戻る</button><div className="flex items-center gap-2 text-sm"><button disabled={busy||navIndex<=0} onClick={()=>showWorker(navNames[navIndex-1])} className="border rounded-lg px-3 py-2 disabled:opacity-40">‹ 前の作業員</button><span className="text-slate-500">{navIndex+1} / {navNames.length}</span><button disabled={busy||navIndex<0||navIndex>=navNames.length-1} onClick={()=>showWorker(navNames[navIndex+1])} className="border rounded-lg px-3 py-2 disabled:opacity-40">次の作業員 ›</button></div></div>
                  <div className="px-4 py-2 flex flex-wrap items-center gap-3"><div className="rounded-full bg-slate-100 w-9 h-9 grid place-items-center text-lg font-bold text-slate-600">{(selectedSavedProfile?.full_name||selectedWorker).slice(0,1)}</div><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-bold text-slate-900">{selectedSavedProfile?.full_name||selectedWorker}</h2><span className="text-xs bg-slate-100 rounded-full px-2 py-1">{retiredNames.includes(selectedWorker)?'退職済み':'在籍中'}</span></div><p className="text-sm text-slate-500">{selectedSavedProfile?.employment_type||'雇用区分未登録'}{retiredNames.includes(selectedWorker)?` ・退職日 ${fmtDate(retirementDateFor(selectedWorker))}`:''}</p></div></div>
                  <div className="flex flex-wrap gap-x-2 px-3">{([['overview','概要'],['profile','基本情報'],['qualification',`資格・講習 (${selectedQualifications.length})`],['health',`健康診断 (${selectedHealth.length})`],['documents',`その他書類 (${selectedDocuments.filter(x=>x.document_type==='safety'||x.document_type==='other').length})`]] as const).map(([key,label])=><button key={key} onClick={()=>setTab(key)} className={`px-3 py-2 text-sm font-bold border-b-2 ${tab===key?'border-blue-600 text-blue-700':'border-transparent text-slate-600'}`}>{label}</button>)}</div>
                </div>

                <div className="p-3 md:p-4">
                  {loading ? <div className="py-16 text-center font-black text-slate-400">🔄 読み込み中...</div> : null}

                  {!loading && tab==='overview' && <div className="space-y-5">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{([['保有資格',`${selectedQualifications.length}件`,'qualification'],['健康診断',`${personalHealth.length}種類`,'health'],['その他書類',`${selectedDocuments.filter(x=>x.document_type!=='qualification'&&x.document_type!=='health').length}件`,'documents'],['基本情報',selectedSavedProfile?'登録済み':'未登録','profile']] as const).map(([label,value,target])=><button key={label} onClick={()=>setTab(target)} className="text-left border rounded-xl p-4 hover:bg-blue-50"><div className="text-sm text-slate-500">{label}</div><div className="mt-2 text-xl font-bold text-slate-900">{value}</div><div className="mt-2 text-xs text-blue-700">詳細を見る ›</div></button>)}</div>
                    <div className="rounded-xl border p-4"><h3 className="font-bold mb-3">基本情報の概要</h3><dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">{[['氏名',selectedSavedProfile?.full_name||selectedWorker],['雇用区分',selectedSavedProfile?.employment_type||'－'],['年齢',yearsSince(selectedSavedProfile?.birth_date)==='－'?'－':`${yearsSince(selectedSavedProfile?.birth_date)}歳`],['勤続年数',retiredNames.includes(selectedWorker)?'－':yearsSince(selectedSavedProfile?.hire_date)==='－'?'－':`${yearsSince(selectedSavedProfile?.hire_date)}年`],['入社日',fmtDate(selectedSavedProfile?.hire_date)],['退職日',fmtDate(retirementDateFor(selectedWorker))]].map(([label,value])=><div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 font-semibold break-words">{value||'－'}</dd></div>)}</dl><button onClick={()=>setTab('profile')} className="mt-4 text-sm font-bold text-blue-700">基本情報を確認・編集 ›</button></div>
                    {!retiredNames.includes(selectedWorker)&&<div className="border rounded-xl p-4"><h3 className="font-bold">期限の要確認事項 <span className="ml-1 text-slate-500 text-sm">{personalWarnings.length}件</span></h3>{personalWarnings.length?personalWarnings.map((w,i)=><button key={i} onClick={()=>setTab(w.target)} className="flex w-full items-center justify-between gap-3 border-b py-3 text-left text-sm"><span>{w.label}</span>{badge(w.value)}</button>):<p className="text-sm text-slate-500 mt-3">登録済みの期限に関する警告はありません。</p>}</div>}
                    <div className="border rounded-xl p-4"><div className="flex justify-between items-center mb-3"><h3 className="font-bold">健康診断の最新記録</h3><button onClick={()=>setTab('health')} className="text-sm font-bold text-blue-700">履歴を見る ›</button></div><div className="overflow-x-auto"><table className="w-full min-w-[440px] text-sm text-left"><thead className="bg-slate-100"><tr><th className="p-3">種類</th><th className="p-3">受診日</th><th className="p-3">次回期限</th></tr></thead><tbody className="divide-y">{personalHealth.map(({kind,row})=><tr key={kind}><td className="p-3">{kind}</td><td className="p-3">{fmtDate(row?.exam_date)}</td><td className="p-3">{fmtDate(row?.next_due_date)} {row?.next_due_date&&badge(status(row.next_due_date))}</td></tr>)}</tbody></table></div>{!personalHealth.length&&<p className="text-sm text-slate-500 p-3">受診記録はまだありません。</p>}</div>
                  </div>}

                  {!loading && tab==='profile' && <div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">基本情報</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>setEditor('profile')} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">編集・登録</button></div></div>
                    {selectedSavedProfile ? (
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 border-b border-slate-200 pb-3">
                          <div>
                            <div className="text-xs font-semibold text-slate-700">✓ 保存済み</div>
                            <div className="text-lg font-semibold text-slate-700">登録済み台帳</div>
                          </div>
                          <div className="text-xs font-bold text-slate-700">最終更新：{selectedSavedProfile.updated_at ? new Date(selectedSavedProfile.updated_at).toLocaleString('ja-JP') : '-'}</div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-5 gap-y-3 mt-4 text-sm">
                          {[
                            ['氏名（フルネーム）', selectedSavedProfile.full_name],
                            ['社員番号', selectedSavedProfile.employee_no],
                            ['雇用区分', selectedSavedProfile.employment_type],
                            ['入社日', fmtDate(selectedSavedProfile.hire_date)],
                            ['生年月日', fmtDate(selectedSavedProfile.birth_date)],
                            ['血液型', selectedSavedProfile.blood_type],
                            ['住所', selectedSavedProfile.address],
                            ['緊急連絡先', selectedSavedProfile.emergency_contact]
                          ].map(([label, value]) => (
                            <div key={String(label)} className="rounded-lg bg-white border border-slate-200 px-3 py-2.5">
                              <div className="text-[11px] font-semibold text-slate-400">{label}</div>
                              <div className="mt-0.5 font-semibold text-slate-900 break-words">{value || '－'}</div>
                            </div>
                          ))}
                        </div>
                        {selectedSavedProfile.notes && (
                          <div className="mt-3 rounded-lg bg-white border border-slate-200 px-3 py-2.5">
                            <div className="text-[11px] font-semibold text-slate-400">管理メモ</div>
                            <div className="mt-1 whitespace-pre-wrap text-sm font-bold text-slate-800">{selectedSavedProfile.notes}</div>
                          </div>
                        )}
                        <div className="mt-3 text-xs font-bold text-slate-700">変更するときは「編集」を押してください。</div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm font-bold text-slate-500">この作業員の台帳はまだ登録されていません。「編集・登録」を押して入力してください。</div>
                    )}
<details open={!!rosterImportPreview || rosterImportLoading} className="rounded-lg border border-slate-200 bg-white"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">作業員名簿Excelから一括取込（全員対象）</summary><div className="p-3 border-t space-y-3">                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                        <div>
                          <div className="font-semibold text-slate-900 text-base">📥 作業員名簿Excelから自動入力</div>
                          <p className="mt-1 text-sm text-slate-700 font-medium">現在の「作業員名簿」Excel（.xls / .xlsx）から、氏名・入社日・生年月日・血液型・住所・緊急連絡先・健康診断・資格/講習を読み取ります。</p>
                          <p className="mt-1 text-xs text-slate-600">※「退職者」「原本」シートは除外します。既に入力済みの台帳内容は上書きせず、空欄だけ補完します。まず確認画面を出し、登録ボタンを押すまでSupabaseへ保存しません。</p>
                        </div>
                        <label className={`shrink-0 rounded-lg px-3 py-2 font-semibold text-center cursor-pointer ${rosterImportLoading?'bg-slate-300 text-slate-500':'bg-blue-600 hover:bg-blue-700 text-white'}`}>
                          {rosterImportLoading ? '名簿確認中…' : '📄 作業員名簿を選択'}
                          <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={rosterImportLoading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0]; if(f) previewRosterExcel(f); e.currentTarget.value='';}} />
                        </label>
                      </div>

                      {rosterImportPreview && (
                        <div className="mt-4 space-y-3">
                          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2 text-xs font-semibold">
                            <div className="rounded-lg bg-white border border-slate-200 p-3">対象<br/><span className="text-lg text-slate-700">{rosterImportPreview.summary.workers}</span>名</div>
                            <div className="rounded-lg bg-white border border-slate-200 p-3">一致<br/><span className="text-lg text-slate-700">{rosterImportPreview.summary.matched}</span>名</div>
                            <div className="rounded-lg bg-white border border-slate-200 p-3">台帳新規<br/><span className="text-lg text-blue-700">{rosterImportPreview.summary.newProfiles}</span>名</div>
                            <div className="rounded-lg bg-white border border-cyan-100 p-3">空欄補完<br/><span className="text-lg text-cyan-700">{rosterImportPreview.summary.fillProfiles}</span>名</div>
                            <div className="rounded-lg bg-white border border-slate-200 p-3">健診追加<br/><span className="text-lg text-slate-700">{rosterImportPreview.summary.newHealth}</span>件</div>
                            <div className="rounded-lg bg-white border border-amber-100 p-3">資格追加<br/><span className="text-lg text-amber-700">{rosterImportPreview.summary.newQualifications}</span>件</div>
                            <div className="rounded-lg bg-white border border-rose-100 p-3">未一致<br/><span className="text-lg text-rose-700">{rosterImportPreview.summary.unmatched}</span>名</div>
                          </div>
                          <div className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full min-w-[780px] text-xs">
                              <thead className="sticky top-0 bg-slate-100 z-10"><tr><th className="p-2 text-left">状態</th><th className="p-2 text-left">作業員</th><th className="p-2 text-left">氏名</th><th className="p-2 text-left">入社日</th><th className="p-2 text-left">生年月日</th><th className="p-2 text-left">血液型</th><th className="p-2 text-left">健診</th><th className="p-2 text-left">資格</th><th className="p-2 text-left">職種/経験</th></tr></thead>
                              <tbody className="divide-y divide-slate-100">
                                {rosterImportPreview.rows.map((row, idx) => (
                                  <tr key={`${row.source_sheet}-${row.source_row}-${idx}`} className={row.status==='unmatched'?'bg-rose-50':''}>
                                    <td className="p-2 font-semibold">{row.status==='unmatched'?<span className="text-rose-700">未一致</span>:row.profileAction==='new'?<span className="text-blue-700">新規</span>:row.profileAction==='fill'?<span className="text-cyan-700">空欄補完</span>:<span className="text-slate-500">登録済み</span>}</td>
                                    <td className="p-2 font-semibold">{row.worker_name || '－'}</td>
                                    <td className="p-2">{row.source_full_name || '－'}</td>
                                    <td className="p-2">{row.hire_date || '－'}</td>
                                    <td className="p-2">{row.birth_date || '－'}</td>
                                    <td className="p-2">{row.blood_type || '－'}</td>
                                    <td className="p-2">{row.newHealth ? `追加 ${row.health_exam_date}` : (row.health_exam_date || '－')}</td>
                                    <td className="p-2">{row.newQualifications ? `新規 ${row.newQualifications}件` : `${row.qualifications.length}件`}</td>
                                    <td className="p-2">{[row.job_type, row.experience_years ? `${row.experience_years}年` : ''].filter(Boolean).join(' / ') || '－'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {rosterImportPreview.summary.unmatched > 0 && <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-800">⚠️ 「未一致」は作業員マスタの名前と自動一致できなかったため登録しません。作業員マスタ名を確認してください。</div>}
                          <div className="flex flex-wrap justify-end gap-2">
                            <button type="button" onClick={()=>setRosterImportPreview(null)} disabled={rosterImportLoading} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700 disabled:opacity-50">キャンセル</button>
                            <button type="button" onClick={commitRosterExcel} disabled={rosterImportLoading || rosterImportPreview.summary.matched===0} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 font-semibold disabled:opacity-50">{rosterImportLoading?'登録中…':'✓ 確認した内容を登録'}</button>
                          </div>
                        </div>
                      )}
                    </div>
</div></details>{editor==='profile'&&<LedgerDialog title={'基本情報を編集：'+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setProfileDraft(selectedSavedProfile?{...selectedSavedProfile}:emptyProfile(selectedWorker));setEditor('');}}}>                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {[['full_name','氏名（フルネーム）','text'],['employee_no','社員番号','text'],['employment_type','雇用区分','text'],['hire_date','入社日','date'],['birth_date','生年月日','date'],['blood_type','血液型','text']].map(([key,label,type])=><label key={key} className="text-sm font-semibold text-slate-700">{label}<input type={type} value={(profileDraft as any)[key]||''} onChange={(e)=>setProfileDraft(p=>({...p,[key]:e.target.value}))} className="mt-1.5 w-full rounded-lg border border-slate-300 p-2 font-normal bg-white" /></label>)}
                    </div>
                    <label className="block text-sm font-semibold text-slate-700">住所<input value={profileDraft.address||''} onChange={(e)=>setProfileDraft(p=>({...p,address:e.target.value}))} className="mt-1.5 w-full rounded-lg border border-slate-300 p-2 font-normal" /></label>
                    <label className="block text-sm font-semibold text-slate-700">緊急連絡先<input value={profileDraft.emergency_contact||''} onChange={(e)=>setProfileDraft(p=>({...p,emergency_contact:e.target.value}))} className="mt-1.5 w-full rounded-lg border border-slate-300 p-2 font-normal" /></label>
                    <label className="block text-sm font-semibold text-slate-700">管理メモ<textarea value={profileDraft.notes||''} onChange={(e)=>setProfileDraft(p=>({...p,notes:e.target.value}))} className="mt-1.5 w-full min-h-24 rounded-lg border border-slate-300 p-2 font-normal" /></label>
                    <div className="flex justify-end"><button onClick={saveProfile} disabled={saving} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 font-semibold disabled:opacity-50">💾 台帳を保存</button></div>
</LedgerDialog>}
                  </div>}

                  {!loading && tab==='qualification' && <div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">保有資格（{selectedQualifications.length}件）</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>{setQualificationDraft(emptyQualification(selectedWorker));setEditor('qualification');}} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">＋ 資格追加</button></div></div>
                    <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[680px] text-sm"><thead className="bg-slate-100"><tr><th className="p-3 text-left">区分</th><th className="p-3 text-left">資格・講習</th><th className="p-3 text-left">修了証番号</th><th className="p-3 text-left">取得日</th><th className="p-3 text-left">有効期限</th><th className="p-3"></th></tr></thead><tbody className="divide-y">{selectedQualifications.map((q)=><tr key={q.id||`${q.qualification_name}-${q.acquired_date}`} className={isExpired(q.expiry_date)?'bg-rose-50':isWithinDays(q.expiry_date,60)?'bg-amber-50':''}><td className="p-3 font-bold">{q.category||'-'}</td><td className="p-3 font-semibold">{q.qualification_name}</td><td className="p-3">{q.certificate_no||'-'}</td><td className="p-3">{fmtDate(q.acquired_date)}</td><td className="p-3">{q.expiry_date?(isExpired(q.expiry_date)?`⚠️ 期限切れ ${fmtDate(q.expiry_date)}`:isWithinDays(q.expiry_date,60)?`⚠️ 60日以内 ${fmtDate(q.expiry_date)}`:fmtDate(q.expiry_date)):'-'}</td><td className="p-3 text-right"><button onClick={()=>{setQualificationDraft({...q});setEditor('qualification');}} className="text-blue-600 font-semibold mr-3">編集</button><button onClick={()=>deleteQualification(q.id)} className="text-rose-600 font-semibold">削除</button></td></tr>)}</tbody></table>{selectedQualifications.length===0&&<div className="p-8 text-center text-slate-400 font-bold">資格情報はまだありません。</div>}</div>
<div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">資格証・修了証（{selectedQualificationDocuments.length}件）</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>{setDocTitle('');setEditor('qdoc');}} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">＋ 書類追加</button></div></div>
<div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">{selectedQualificationDocuments.map((doc)=><div key={doc.id} className="rounded-lg bg-white border border-slate-200 p-3 flex justify-between gap-2"><div className="min-w-0"><div className="font-semibold break-words">{doc.title||'資格証'}</div><div className="text-xs text-slate-500 mt-1">{doc.file_size?`${(doc.file_size/1024/1024).toFixed(2)} MB`:'-'}</div></div><div className="flex gap-1 shrink-0"><button onClick={()=>openDocument(doc)} className="rounded-lg bg-white text-blue-700 px-2 py-1.5 text-xs font-semibold">開く</button><button onClick={()=>renameDocument(doc)} className="rounded-lg bg-amber-50 text-amber-700 px-2 py-1.5 text-xs font-semibold">名前変更</button><button onClick={()=>deleteDocument(doc)} className="rounded-lg bg-rose-50 text-rose-700 px-2 py-1.5 text-xs font-semibold">削除</button></div></div>)}{selectedQualificationDocuments.length===0&&<div className="md:col-span-2 text-center text-slate-500 text-sm font-bold py-4">資格証画像はまだありません。</div>}</div><details open={!!excelImportPreview || excelImportLoading} className="rounded-lg border border-slate-200 bg-white"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">資格情報のExcel一括登録（全員対象）</summary><div className="p-3 border-t space-y-3">                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                        <div>
                          <div className="font-semibold text-blue-950 text-lg">📥 Excelから資格を一括登録</div>
                          <p className="mt-1 text-sm text-blue-800 font-bold">現在使用している資格管理Excel（作業員ごとのシート）を選ぶと、作業員名・区分・資格名・修了証番号・取得日を自動で読み取ります。</p>
                          <p className="mt-1 text-xs text-blue-700">※ すぐには登録せず、まず読み取り結果を確認します。既存データは上書き・削除しません。</p>
                        </div>
                        <label className={`shrink-0 rounded-lg px-3 py-2 font-semibold text-center cursor-pointer ${excelImportLoading?'bg-slate-300 text-slate-500':'bg-blue-600 hover:bg-blue-700 text-white'}`}>
                          {excelImportLoading ? 'Excel確認中…' : '📄 Excelを選択'}
                          <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" disabled={excelImportLoading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0]; if(f) previewQualificationExcel(f); e.currentTarget.value='';}} />
                        </label>
                      </div>
                    </div>

                    {excelImportPreview && <div className="rounded-lg border border-slate-300 bg-white overflow-hidden shadow-sm">
                      <div className="p-3 border-b border-slate-200">
                        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                          <div>
                            <div className="font-semibold text-slate-900">読み取り結果：{excelImportPreview.fileName}</div>
                            <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
                              <span className="rounded-full bg-emerald-100 text-slate-700 px-3 py-1.5">新規 {excelImportPreview.summary.newCount}件</span>
                              <span className="rounded-full bg-slate-100 text-slate-700 px-3 py-1.5">登録済み {excelImportPreview.summary.duplicateCount}件</span>
                              <span className="rounded-full bg-rose-100 text-rose-800 px-3 py-1.5">作業員未一致 {excelImportPreview.summary.unmatchedCount}件</span>
                              <span className="rounded-full bg-blue-100 text-blue-800 px-3 py-1.5">全 {excelImportPreview.summary.total}件 / {excelImportPreview.summary.sheets}シート</span>
                            </div>
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <button type="button" onClick={()=>setExcelImportPreview(null)} disabled={excelImportLoading} className="rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2.5 font-semibold">取消</button>
                            <button type="button" onClick={commitQualificationExcel} disabled={excelImportLoading || excelImportPreview.summary.newCount===0} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 font-semibold disabled:opacity-40">✓ 新規 {excelImportPreview.summary.newCount}件を登録</button>
                          </div>
                        </div>
                        {excelImportPreview.summary.unmatchedCount>0 && <div className="mt-3 rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800 font-bold">⚠️ 「作業員未一致」は登録されません。Excelのシート名・氏名が現在の作業員マスタと一致しているか確認してください。</div>}
                      </div>
                      <div className="max-h-[420px] overflow-auto">
                        <table className="w-full min-w-[1050px] text-sm">
                          <thead className="sticky top-0 bg-slate-100 z-10"><tr><th className="p-3 text-left">状態</th><th className="p-3 text-left">作業員</th><th className="p-3 text-left">区分</th><th className="p-3 text-left">資格・講習</th><th className="p-3 text-left">修了証番号</th><th className="p-3 text-left">取得日</th><th className="p-3 text-left">元シート</th></tr></thead>
                          <tbody className="divide-y divide-slate-100">{excelImportPreview.rows.map((row,idx)=><tr key={`${row.source_sheet}-${row.source_row}-${idx}`} className={row.status==='unmatched'?'bg-rose-50':row.status==='duplicate'?'bg-slate-50':''}><td className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.status==='new'?'bg-emerald-100 text-emerald-800':row.status==='duplicate'?'bg-slate-200 text-slate-700':'bg-rose-100 text-rose-800'}`}>{row.status==='new'?'新規':row.status==='duplicate'?'登録済み':'未一致'}</span></td><td className="p-3 font-semibold">{row.worker_name||row.source_worker_name||'-'}</td><td className="p-3 font-bold">{row.category||'-'}</td><td className="p-3 font-semibold">{row.qualification_name}</td><td className="p-3">{row.certificate_no||'-'}</td><td className="p-3">{fmtDate(row.acquired_date)}</td><td className="p-3 text-xs text-slate-500">{row.source_sheet} / {row.source_row}行目</td></tr>)}</tbody>
                        </table>
                      </div>
                    </div>}
</div></details><details open={!!qualificationPackPreview || qualificationPackLoading} className="rounded-lg border border-slate-200 bg-white"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">資格証の取込パック一括登録（全員対象）</summary><div className="p-3 border-t space-y-3">                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                        <div>
                          <div className="font-semibold text-slate-700 text-lg">📥 資格証画像をExcel取込パックから一括登録</div>
                          <p className="mt-1 text-sm text-slate-700 font-bold">添付の資格証Excelから変換した取込パックを選ぶと、現在の作業員マスタに一致する人の資格証画像だけを登録します。</p>
                          <p className="mt-1 text-xs text-slate-700">画像はA4印刷を想定してJPEG品質86%・長辺最大2200pxで保存。元Excel内のEMF画像も印刷用JPEGへ変換済みです。</p>
                        </div>
                        <label className={`shrink-0 rounded-lg px-3 py-2 font-semibold text-center cursor-pointer ${qualificationPackLoading?'bg-slate-300 text-slate-500':'bg-blue-600 hover:bg-blue-700 text-white'}`}>
                          {qualificationPackLoading ? (qualificationPackProgress || '確認中…') : '📦 資格証取込パックを選択'}
                          <input type="file" accept=".qpack,.zip,application/zip" disabled={qualificationPackLoading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0]; if(f) previewQualificationPackFile(f); e.currentTarget.value='';}} />
                        </label>
                      </div>

                      {qualificationPackPreview && <div className="mt-4 rounded-lg bg-white border border-slate-200 overflow-hidden">
                        <div className="p-4 border-b border-slate-200">
                          <div className="font-semibold text-slate-900">取込確認：{qualificationPackPreview.sourceFile || qualificationPackPreview.fileName}</div>
                          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
                            <span className="rounded-full bg-emerald-100 text-slate-700 px-3 py-1.5">新規画像 {qualificationPackPreview.summary.newCount}枚</span>
                            <span className="rounded-full bg-blue-100 text-blue-800 px-3 py-1.5">対象作業員 {qualificationPackPreview.summary.matchedWorkers}名</span>
                            <span className="rounded-full bg-amber-100 text-amber-800 px-3 py-1.5">名称更新 {qualificationPackPreview.summary.renameCount}枚</span>
                            <span className="rounded-full bg-slate-100 text-slate-700 px-3 py-1.5">登録済み {qualificationPackPreview.summary.duplicateCount}枚</span>
                            <span className="rounded-full bg-rose-100 text-rose-800 px-3 py-1.5">未一致 {qualificationPackPreview.summary.unmatchedCount}枚</span>
                          </div>
                          <div className="mt-3 flex gap-2 justify-end">
                            <button type="button" onClick={()=>{setQualificationPackPreview(null);setQualificationPackFile(null);}} disabled={qualificationPackLoading} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-semibold text-slate-700">取消</button>
                            <button type="button" onClick={commitQualificationPack} disabled={qualificationPackLoading || (qualificationPackPreview.summary.newCount===0 && qualificationPackPreview.summary.renameCount===0)} className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 font-semibold disabled:opacity-50">✓ 新規{qualificationPackPreview.summary.newCount}枚・名称更新{qualificationPackPreview.summary.renameCount}枚を反映</button>
                          </div>
                        </div>
                        <div className="max-h-[320px] overflow-auto">
                          <table className="w-full min-w-[720px] text-sm"><thead className="sticky top-0 bg-slate-100"><tr><th className="p-3 text-left">状態</th><th className="p-3 text-left">作業員</th><th className="p-3 text-left">元シート</th><th className="p-3 text-left">画像</th></tr></thead><tbody className="divide-y divide-slate-100">
                            {qualificationPackPreview.rows.map((row,idx)=><tr key={`${row.file}-${idx}`} className={row.status==='unmatched'?'bg-rose-50':row.status==='duplicate'?'bg-slate-50':row.status==='rename'?'bg-amber-50':''}><td className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.status==='new'?'bg-emerald-100 text-emerald-800':row.status==='rename'?'bg-amber-100 text-amber-800':row.status==='duplicate'?'bg-slate-200 text-slate-700':'bg-rose-100 text-rose-800'}`}>{row.status==='new'?'新規':row.status==='rename'?'名称更新':row.status==='duplicate'?'登録済み':'未一致'}</span></td><td className="p-3 font-semibold">{row.worker_name||row.sourceWorker}</td><td className="p-3">{row.title}</td><td className="p-3 text-xs text-slate-500">{row.sourceSheet} #{row.imageIndex}</td></tr>)}
                          </tbody></table>
                        </div>
                        {qualificationPackPreview.summary.unmatchedCount>0 && <div className="p-3 bg-rose-50 border-t border-rose-100 text-xs font-bold text-rose-800">⚠️ 未一致の画像は登録しません。現在の作業員マスタにいる人だけが対象です。</div>}
                      </div>}
                    </div>
</div></details>{editor==='qualification'&&<LedgerDialog title={(qualificationDraft.id?'資格を編集：':'資格を追加：')+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setQualificationDraft(emptyQualification(selectedWorker));setEditor('');}}}>                    <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="font-semibold text-slate-700">{qualificationDraft.id ? '資格・講習を編集' : '資格・講習を新規追加'}</div>{qualificationDraft.id && <button type="button" onClick={()=>setQualificationDraft(emptyQualification(selectedWorker))} className="rounded-lg bg-white border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700">新規追加に切替</button>}</div><div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mt-3">
                      <select value={qualificationDraft.category||''} onChange={(e)=>setQualificationDraft(q=>({...q,category:e.target.value}))} className="rounded-lg border p-2 font-normal"><option>技能講習</option><option>特別教育</option><option>資格</option><option>運転免許証</option><option>その他</option></select>
                      <datalist id="ledger-qualification-names">{suggestedNames.map(n=><option key={n} value={n}/>)}</datalist><input list="ledger-qualification-names" value={qualificationDraft.qualification_name||''} onChange={(e)=>setQualificationDraft(q=>({...q,qualification_name:e.target.value}))} placeholder="資格・講習名" className="rounded-lg border p-2 font-normal" />
                      <input value={qualificationDraft.certificate_no||''} onChange={(e)=>setQualificationDraft(q=>({...q,certificate_no:e.target.value}))} placeholder="修了証番号" className="rounded-lg border p-2 font-normal" />
                      <label className="text-xs text-slate-600">取得日<input type="date" value={qualificationDraft.acquired_date||''} onChange={(e)=>setQualificationDraft(q=>({...q,acquired_date:e.target.value}))} className="mt-1 w-full rounded-lg border p-2" /></label>
                      <label className="text-xs font-semibold text-slate-600">有効期限<input type="date" value={qualificationDraft.expiry_date||''} onChange={(e)=>setQualificationDraft(q=>({...q,expiry_date:e.target.value}))} className="mt-1 w-full rounded-lg border p-2 font-normal bg-white" /></label>
                      <input value={qualificationDraft.issuing_body||''} onChange={(e)=>setQualificationDraft(q=>({...q,issuing_body:e.target.value}))} placeholder="発行元（任意）" className="rounded-lg border p-2 font-normal" />
                      <input value={qualificationDraft.notes||''} onChange={(e)=>setQualificationDraft(q=>({...q,notes:e.target.value}))} placeholder="メモ" className="rounded-lg border p-2 font-normal" />
                      <button onClick={saveQualification} disabled={saving} className="rounded-lg bg-blue-600 text-white p-3 font-semibold">{saving ? '保存中…' : qualificationDraft.id ? '変更を保存' : '＋ 新規追加'}</button>
                    </div></div>
</LedgerDialog>}{editor==='qdoc'&&<LedgerDialog title={'資格証を追加：'+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setDocTitle('');setEditor('');}}}><div className="mt-3 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2"><input value={docTitle} onChange={(e)=>setDocTitle(e.target.value)} placeholder="資格証名（例：玉掛け技能講習修了証）" className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-bold"/><label className={`rounded-lg px-4 py-2.5 font-semibold text-center cursor-pointer ${uploading?'bg-slate-300 text-slate-500':'bg-white border border-slate-200 text-emerald-700'}`}>📎 資格証を1枚追加<input type="file" accept="image/*,.pdf,application/pdf" disabled={uploading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0];if(f)uploadDocument(f,'qualification',docTitle);e.currentTarget.value='';}}/></label></div></LedgerDialog>}
                  </div>}

                  {!loading && tab==='health' && <div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">最新の健康診断</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>{setHealthDraft(emptyHealth(selectedWorker));setEditor('health');}} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">＋ 健診登録</button></div></div>
<div className="overflow-x-auto border rounded-lg"><table className="w-full text-sm text-left"><thead className="bg-slate-100"><tr><th className="p-2">健診種類</th><th className="p-2">最新受診日</th><th className="p-2">次回期限</th></tr></thead><tbody className="divide-y">{personalHealth.map(({kind,row})=><tr key={kind}><td className="p-2">{kind}</td><td className="p-2">{fmtDate(row?.exam_date)}</td><td className="p-2">{fmtDate(row?.next_due_date)} {row?.next_due_date&&badge(status(row.next_due_date))}</td></tr>)}</tbody></table>{!personalHealth.length&&<p className="p-4 text-center text-sm text-slate-500">受診記録はまだありません。</p>}</div><details  className="rounded-lg border border-slate-200 bg-white"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">受診履歴（{selectedHealth.length}件）・編集</summary><div className="p-3 border-t space-y-3">                    <div className="overflow-x-auto rounded-lg border border-slate-200"><table className="w-full min-w-[780px] text-sm"><thead className="bg-slate-100"><tr><th className="p-3 text-left">受診日</th><th className="p-3 text-left">健診種類</th><th className="p-3 text-left">医療機関</th><th className="p-3 text-left">血圧</th><th className="p-3 text-left">判定</th><th className="p-3 text-left">次回期限</th><th className="p-3"></th></tr></thead><tbody className="divide-y">{selectedHealth.map((h)=><tr key={h.id||`${h.exam_date}-${h.notes}`}><td className="p-3 font-semibold">{fmtDate(h.exam_date)}</td><td className="p-3 font-bold">{healthMetaValue(h.notes,'健診種類')||'-'}</td><td className="p-3">{healthMetaValue(h.notes,'医療機関')||'-'}</td><td className="p-3">{h.systolic||'-'} / {h.diastolic||'-'}</td><td className="p-3">{h.judgement||'-'}</td><td className="p-3">{h.next_due_date?(isExpired(h.next_due_date)?`⚠️ 期限切れ ${fmtDate(h.next_due_date)}`:isWithinDays(h.next_due_date,60)?`⚠️ 60日以内 ${fmtDate(h.next_due_date)}`:fmtDate(h.next_due_date)):'-'}</td><td className="p-3 text-right"><button onClick={()=>{setHealthDraft({...h});setEditor('health');}} className="text-blue-600 font-semibold mr-3">編集</button><button onClick={()=>deleteHealth(h.id)} className="text-rose-600 font-semibold">削除</button></td></tr>)}</tbody></table>{selectedHealth.length===0&&<div className="p-8 text-center text-slate-400 font-bold">健康診断履歴はまだありません。</div>}</div>
</div></details><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">健康診断書（{selectedHealthDocuments.length}件）</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>{setDocTitle('');setEditor('hdoc');}} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">＋ 書類追加</button></div></div>
<div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">{selectedHealthDocuments.map((doc)=><div key={doc.id} className="rounded-lg border bg-white p-3 flex justify-between gap-2"><div className="min-w-0"><div className="font-semibold break-words">{doc.title||'健康診断書'}</div><div className="text-xs text-slate-500 mt-1">{doc.file_size?`${(doc.file_size/1024/1024).toFixed(2)} MB`:'-'}</div></div><div className="flex gap-1 shrink-0"><button onClick={()=>openDocument(doc)} className="rounded-lg bg-white text-blue-700 px-2 py-1.5 text-xs font-semibold">開く</button><button onClick={()=>renameDocument(doc)} className="rounded-lg bg-amber-50 text-amber-700 px-2 py-1.5 text-xs font-semibold">名前変更</button><button onClick={()=>deleteDocument(doc)} className="rounded-lg bg-rose-50 text-rose-700 px-2 py-1.5 text-xs font-semibold">削除</button></div></div>)}{selectedHealthDocuments.length===0&&<div className="md:col-span-2 text-center text-slate-500 text-sm font-bold py-4">健康診断書はまだありません。</div>}</div><details open={!!healthPackPreview || healthPackLoading} className="rounded-lg border border-slate-200 bg-white"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-700">健康診断書の取込パック一括登録（全員対象）</summary><div className="p-3 border-t space-y-3">                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4"><div><div className="font-semibold text-slate-700 text-lg">📥 健康診断書をまとめて一括登録</div><p className="mt-1 text-sm text-slate-700 font-bold">複数人分のPDFを軽量化した取込パックから、現在の作業員マスタにいる人だけ登録します。</p><p className="mt-1 text-xs text-slate-700">A4印刷を想定したJPEGで保存し、元の大きなPDFをそのまま保存しません。</p></div><label className={`shrink-0 rounded-lg px-3 py-2 font-semibold text-center cursor-pointer ${healthPackLoading?'bg-slate-300 text-slate-500':'bg-blue-600 hover:bg-blue-700 text-white'}`}>{healthPackLoading?(healthPackProgress||'確認中…'):'📦 健康診断書取込パックを選択'}<input type="file" accept=".hpack,.zip,application/zip" disabled={healthPackLoading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0];if(f)previewHealthPackFile(f);e.currentTarget.value='';}} /></label></div>
                      {healthPackPreview&&<div className="mt-4 rounded-lg bg-white border border-slate-200 overflow-hidden"><div className="p-4 border-b border-slate-200"><div className="font-semibold">取込確認：{healthPackPreview.fileName}</div><div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-full bg-emerald-100 text-slate-700 px-3 py-1.5">新規 {healthPackPreview.summary.newCount}件</span><span className="rounded-full bg-blue-100 text-blue-800 px-3 py-1.5">対象作業員 {healthPackPreview.summary.matchedWorkers}名</span><span className="rounded-full bg-slate-100 text-slate-700 px-3 py-1.5">登録済み {healthPackPreview.summary.duplicateCount}件</span><span className="rounded-full bg-rose-100 text-rose-800 px-3 py-1.5">未一致 {healthPackPreview.summary.unmatchedCount}件</span></div><div className="mt-3 flex gap-2 justify-end"><button onClick={()=>{setHealthPackPreview(null);setHealthPackFile(null);}} className="rounded-lg border bg-white px-4 py-2.5 font-semibold">取消</button><button onClick={commitHealthPack} disabled={healthPackLoading||healthPackPreview.summary.newCount===0} className="rounded-lg bg-blue-600 text-white px-5 py-2.5 font-semibold disabled:opacity-50">✓ 新規{healthPackPreview.summary.newCount}件を登録</button></div></div><div className="max-h-[300px] overflow-auto"><table className="w-full min-w-[850px] text-sm"><thead className="sticky top-0 bg-slate-100"><tr><th className="p-3 text-left">状態</th><th className="p-3 text-left">作業員</th><th className="p-3 text-left">受診日</th><th className="p-3 text-left">種類</th><th className="p-3 text-left">医療機関</th></tr></thead><tbody className="divide-y">{healthPackPreview.rows.map((row,idx)=><tr key={`${row.file}-${idx}`} className={row.status==='unmatched'?'bg-rose-50':row.status==='duplicate'?'bg-slate-50':''}><td className="p-3"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${row.status==='new'?'bg-emerald-100 text-emerald-800':row.status==='duplicate'?'bg-slate-200 text-slate-700':'bg-rose-100 text-rose-800'}`}>{row.status==='new'?'新規':row.status==='duplicate'?'登録済み':'未一致'}</span></td><td className="p-3 font-semibold">{row.worker_name||row.sourceWorker}</td><td className="p-3">{fmtDate(row.examDate)}</td><td className="p-3 font-bold">{row.examType}</td><td className="p-3">{row.hospital}</td></tr>)}</tbody></table></div>{healthPackPreview.summary.unmatchedCount>0&&<div className="p-3 bg-rose-50 text-xs font-bold text-rose-800">⚠️ マスタ未一致の人は登録しません。</div>}</div>}
                    </div>
</div></details>{editor==='health'&&<LedgerDialog title={(healthDraft.id?'健診を編集：':'健診を登録：')+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setHealthDraft(emptyHealth(selectedWorker));setEditor('');}}}>                    <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="font-semibold text-slate-700">健康診断結果を登録</div><p className="mt-1 text-xs font-bold text-slate-700">「いつ・どこの病院で・どの種類の健診を受けたか」を作業員ごとに記録します。</p><div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mt-3">
                      <label className="text-xs font-semibold">受診日<input type="date" value={healthDraft.exam_date||''} onChange={(e)=>setHealthDraft(h=>({...h,exam_date:e.target.value}))} className="mt-1 w-full rounded-lg border p-2 font-normal bg-white" /></label>
                      <datalist id="ledger-health-kinds">{healthKinds.filter(k=>k!=='種類未設定').map(k=><option key={k} value={k}/>)}</datalist><input list="ledger-health-kinds" value={healthMetaValue(healthDraft.notes,'健診種類')} onChange={(e)=>setHealthDraft(h=>({...h,notes:setHealthMetaValue(h.notes,'健診種類',e.target.value)}))} placeholder="健診種類（一般・じん肺・石綿など）" className="rounded-lg border p-2 font-normal" />
                      <input value={healthMetaValue(healthDraft.notes,'医療機関')} onChange={(e)=>setHealthDraft(h=>({...h,notes:setHealthMetaValue(h.notes,'医療機関',e.target.value)}))} placeholder="病院・クリニック名" className="rounded-lg border p-2 font-normal" />
                      <input value={healthDraft.judgement||''} onChange={(e)=>setHealthDraft(h=>({...h,judgement:e.target.value}))} placeholder="判定" className="rounded-lg border p-2 font-normal" />
                      <input type="number" value={healthDraft.systolic??''} onChange={(e)=>setHealthDraft(h=>({...h,systolic:e.target.value}))} placeholder="最高血圧（任意）" className="rounded-lg border p-2 font-normal" />
                      <input type="number" value={healthDraft.diastolic??''} onChange={(e)=>setHealthDraft(h=>({...h,diastolic:e.target.value}))} placeholder="最低血圧（任意）" className="rounded-lg border p-2 font-normal" />
                      <label className="text-xs font-semibold">次回期限<input type="date" value={healthDraft.next_due_date||''} onChange={(e)=>setHealthDraft(h=>({...h,next_due_date:e.target.value}))} className="mt-1 w-full rounded-lg border p-2 font-normal bg-white" /></label>
                      <button onClick={saveHealth} disabled={saving} className="rounded-lg bg-blue-600 text-white p-3 font-semibold">{saving?'保存中…':healthDraft.id?'変更を保存':'登録'}</button>
                    </div></div>
</LedgerDialog>}{editor==='hdoc'&&<LedgerDialog title={'健康診断書を追加：'+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setDocTitle('');setEditor('');}}}><div className="mt-3 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2"><input value={docTitle} onChange={(e)=>setDocTitle(e.target.value)} placeholder="診断書名（例：2026/10/19 一般健康診断）" className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-bold"/><label className={`rounded-lg px-4 py-2.5 font-semibold text-center cursor-pointer ${uploading?'bg-slate-300 text-slate-500':'bg-white border border-slate-200 text-orange-700'}`}>📎 健診書を1枚追加<input type="file" accept="image/*,.pdf,application/pdf" disabled={uploading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0];if(f)uploadDocument(f,'health',docTitle);e.currentTarget.value='';}}/></label></div></LedgerDialog>}
                  </div>}

                  {!loading && tab==='documents' && <div className="space-y-4">
<div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-base text-slate-900">その他書類</h3><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>{setDocTitle('');setEditor('other');}} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">＋ 書類追加</button></div></div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{selectedDocuments.filter(doc=>doc.document_type!=='qualification'&&doc.document_type!=='health').map((doc)=><div key={doc.id} className="rounded-lg border border-slate-200 bg-white p-4 flex items-start justify-between gap-3"><div className="min-w-0"><div className="text-xs font-semibold text-slate-400">{doc.document_type==='qualification'?'資格証':doc.document_type==='health'?'健康診断書':doc.document_type==='safety'?'安全書類':'その他'}</div><div className="mt-1 font-semibold text-slate-900 break-words">{doc.title||'書類'}</div><div className="mt-1 text-xs text-slate-500">{doc.file_size?`${(doc.file_size/1024/1024).toFixed(2)} MB`:'-'} ・ {doc.uploaded_at?new Date(doc.uploaded_at).toLocaleString('ja-JP'):'-'}</div></div><div className="shrink-0 flex gap-2 flex-wrap justify-end"><button onClick={()=>openDocument(doc)} className="rounded-lg bg-white text-blue-700 px-3 py-2 text-xs font-semibold">開く</button><button onClick={()=>renameDocument(doc)} className="rounded-lg bg-amber-50 text-amber-700 px-3 py-2 text-xs font-semibold">名前変更</button><button onClick={()=>deleteDocument(doc)} className="rounded-lg bg-rose-50 text-rose-700 px-3 py-2 text-xs font-semibold">削除</button></div></div>)}{selectedDocuments.filter(doc=>doc.document_type!=='qualification'&&doc.document_type!=='health').length===0&&<div className="md:col-span-2 p-8 text-center text-slate-400 font-bold rounded-lg border border-dashed border-slate-300">保存済み書類はありません。</div>}</div>
{editor==='other'&&<LedgerDialog title={'その他書類を追加：'+selectedWorker} busy={busy} close={()=>{if(window.confirm('入力を破棄して閉じますか？')){setDocTitle('');setEditor('');}}}>                    <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="font-semibold text-slate-700">その他の書類を保存</div><p className="mt-1 text-xs text-slate-700">画像はアップロード前に長辺2200px・JPEG品質88%へ自動圧縮します。PDFは原本のまま10MBまで保存します。</p><div className="grid grid-cols-1 md:grid-cols-[180px_1fr_auto] gap-3 mt-3"><select value={docType} onChange={(e)=>setDocType(e.target.value)} className="rounded-lg border p-2 font-normal bg-white"><option value="safety">安全書類</option><option value="other">その他</option></select><input value={docTitle} onChange={(e)=>setDocTitle(e.target.value)} placeholder="書類名（例：安全書類）" className="rounded-lg border p-2 font-normal bg-white" /><label className={`rounded-lg px-3 py-2 font-semibold text-center cursor-pointer ${uploading?'bg-slate-300 text-slate-500':'bg-blue-600 text-white hover:bg-blue-700'}`}>{uploading?'アップロード中…':'📎 ファイル追加'}<input type="file" accept="image/*,.pdf,application/pdf" disabled={uploading} className="hidden" onChange={(e)=>{const f=e.target.files?.[0]; if(f) uploadDocument(f); e.currentTarget.value='';}} /></label></div></div>
</LedgerDialog>}
                  </div>}


                </div>
              </div>
            )}
          </main>
        </div>
        </div>
      </div>
    </div>
  );
}
