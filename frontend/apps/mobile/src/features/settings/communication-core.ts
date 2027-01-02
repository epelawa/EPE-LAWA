export function validBirthDate(month: string, day: string): boolean {
  if (!month && !day) return true;
  if (!/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return false;
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1) return false;
  const maximum = m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31;
  return d <= maximum;
}
