import { NextResponse } from 'next/server';
import { assertAdmin, supabaseRest } from '../_lib';

export const dynamic = 'force-dynamic';

// 勤怠の判定に必要な２項目だけを取得する読み取り専用API。
export async function GET(request: Request) {
  try {
    await assertAdmin(request);
    const result = await supabaseRest('/rest/v1/worker_profiles?select=worker_name,hire_date&order=worker_name.asc');
    const rows = await result.json();
    if (!Array.isArray(rows)) throw new Error('Invalid worker profile response');
    return NextResponse.json(rows, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: any) {
    return NextResponse.json({ error: '入社日の取得に失敗しました。' }, { status: error?.status === 401 ? 401 : 500 });
  }
}
