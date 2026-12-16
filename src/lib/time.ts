const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const timeOnly = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 저장은 UTC ISO, 화면은 한국 시각(Asia/Seoul)으로 표시한다. */
export function formatKst(iso: string, style: "dateTime" | "time" = "dateTime"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return (style === "time" ? timeOnly : dateTime).format(date);
}
