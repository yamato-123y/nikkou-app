export type MiscExpense = { item: string; price: string };
export const emptyMiscExpense = (): MiscExpense => ({ item: '', price: '' });
export function cleanMiscExpenses(rows: MiscExpense[]): MiscExpense[] {
  return rows.map(r => ({ item: String(r.item ?? '').trim(), price: String(r.price ?? '').trim() }))
    .filter(r => r.item !== '' || r.price !== '');
}
export function readMiscExpenses(report: any): MiscExpense[] {
  if (Array.isArray(report?.otherExpenses)) return cleanMiscExpenses(report.otherExpenses);
  const item = String(report?.otherItem ?? '').trim();
  const price = String(report?.otherPrice ?? '').trim();
  // 旧日報の空欄は0として保存されていた。
  return !item && (!price || Number(price) === 0) ? [] : [{ item, price }];
}
export function miscAmount(row: MiscExpense): number {
  const n = Number(row.price); return Number.isFinite(n) ? n : 0;
}
export function miscTotal(rows: MiscExpense[]): number {
  return rows.reduce((sum, row) => sum + miscAmount(row), 0);
}
export function miscLabel(row: MiscExpense): string { return row.item || '内容未入力'; }
export function miscText(row: MiscExpense): string {
  return `${miscLabel(row)}：${row.price === '' ? '金額未入力' : miscAmount(row).toLocaleString('ja-JP') + '円'}`;
}
export function miscFields(rows: MiscExpense[]) {
  const otherExpenses = cleanMiscExpenses(rows);
  return { otherExpenses, otherItem: otherExpenses.map(miscText).join(' / '), otherPrice: String(miscTotal(otherExpenses)) };
}
