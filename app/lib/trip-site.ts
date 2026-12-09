// Existing site remains enabled until explicitly configured. No database migration.
export const LEGACY_TRIP_SITE = '旧河北郡市クリーンセンター等解体工事(石川県)';
export function isTripSiteMaster(item: any): boolean {
  const name = typeof item === 'string' ? item : item?.name;
  if (!name || name === '置場' || item?.locationType === 'yard') return false;
  if (typeof item?.isTripSite === 'boolean') return item.isTripSite;
  return name === LEGACY_TRIP_SITE;
}
export function isTripSite(locations: any, name: any): boolean {
  if (!name) return false;
  const matches = (Array.isArray(locations) ? locations : []).filter((item: any) => (typeof item === 'string' ? item : item?.name) === name);
  return matches.length === 1 && isTripSiteMaster(matches[0]);
}
export function hasTripReportData(report: any): boolean {
  return ['ishikawaHeavy', 'ishikawaAttach', 'ishikawaOther', 'ishikawaLeaseHeavy', 'ishikawaLeaseAttach', 'ishikawaLeaseOther', 'ishikawaCustomMachines'].some(key => Array.isArray(report?.[key]) && report[key].length > 0) || hasUnokeFuel(report);
}
export function hasUnokeFuel(report: any): boolean {
  return ['unokeFuel', 'unokeRegular'].some(key => String(report?.[key] ?? '').trim() !== '' && Number(report[key]) !== 0);
}
