const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 });

export function formatDate(value: string | null | undefined) {
  if (!value) {
    return "—";
  }
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  const date = new Date(hasOffset || !value.includes("T") ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const isMidnight = date.getHours() === 0 && date.getMinutes() === 0;
  return (isMidnight ? dateFormat : dateTimeFormat).format(date);
}

export function formatNumber(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : numberFormat.format(value);
}
