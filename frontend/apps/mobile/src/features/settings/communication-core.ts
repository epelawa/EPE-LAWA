export function validBirthDate(month: string, day: string): boolean {
  if (!month && !day) return true;
  if (!/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return false;
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1) return false;
  const maximum = m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31;
  return d <= maximum;
}

export function birthdayEmailSwitchDisabled(month: string, day: string, enabled: boolean): boolean {
  return (!month || !day) && !enabled;
}

export type CommunicationAdminForm = {
  birthdayEnabled: boolean;
  checkinEnabled: boolean;
  dailyLimit: string;
  birthdayMessages: string;
  checkinMessages: string;
};

export function communicationAdminMessages(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function communicationAdminProblem(form: CommunicationAdminForm): string | null {
  const daily = Number(form.dailyLimit);
  const birthday = communicationAdminMessages(form.birthdayMessages);
  const checkin = communicationAdminMessages(form.checkinMessages);
  if (!Number.isSafeInteger(daily) || daily < 1 || daily > 50) return "Use a whole-number daily recipient limit between 1 and 50.";
  if (birthday.length < 1 || birthday.length > 10 || checkin.length < 1 || checkin.length > 10) return "Use 1–10 reviewed messages for each email channel.";
  if ([...birthday, ...checkin].some((message) => message.length > 500)) return "Each reviewed message must be 500 characters or fewer.";
  return null;
}

export function communicationAdminPayload(form: CommunicationAdminForm) {
  return {
    p_birthday_enabled: form.birthdayEnabled,
    p_checkin_enabled: form.checkinEnabled,
    p_daily_limit: Number(form.dailyLimit),
    p_timezone: "Africa/Lagos" as const,
    p_birthday_messages: communicationAdminMessages(form.birthdayMessages),
    p_checkin_messages: communicationAdminMessages(form.checkinMessages),
  };
}
