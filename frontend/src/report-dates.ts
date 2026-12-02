export type ReportPeriod = "30" | "90" | "all";

const tijuanaDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Tijuana",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function reportWindow(period: ReportPeriod, now = new Date()) {
  const today = tijuanaDay.format(now);
  const from = new Date(today + "T12:00:00Z");
  if (period !== "all") from.setUTCDate(from.getUTCDate() - Number(period) + 1);
  const start = from.toISOString().slice(0, 10);
  function includes(date: string) {
    const parsed = new Date(date);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date
      : Number.isFinite(parsed.getTime())
        ? tijuanaDay.format(parsed)
        : "";
    return !!day && day <= today && (period === "all" || day >= start);
  }
  return { today, start, includes };
}
