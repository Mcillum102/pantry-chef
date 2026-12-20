export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 把键盘输入整理成 HH:MM：只留数字，第 3 位前自动补冒号（"1930" → "19:30"，"7" → "7"） */
export function formatTimeInput(raw: string) {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}
