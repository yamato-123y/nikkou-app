import { response } from '@/app/lib/server-auth';
export async function POST(){return response({success:false,error:'この旧アップロード機能は廃止されました。'},410);}
