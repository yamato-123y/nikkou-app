// Older login endpoint is deliberately disabled; new login uses /api/session.
import { response } from '../../lib/server-auth';
export async function POST(){return response({success:false,error:'画面を再読み込みしてログインしてください。'},410);}
