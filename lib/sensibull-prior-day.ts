import { priorDayAnalysisSchema, priorDayCatalogSchema, type PriorDayAnalysis, type PriorDayCatalog } from "@/lib/prior-day-schema";

const SENSIBULL_KLRHM_URL = "https://oxide.sensibull.com/v1/compute/klrhm/english";
const DAY_LIMIT = 6;

type SensibullDayRaw = {
  date?: string;
  chart?: string;
  open_interest?: string;
  pcr?: string;
  fii_option?: string;
  fii_futures_data?: string;
  fii_stock_data?: string;
  verdict?: string;
  trades?: string;
  youtube_url?: string;
  detailed_analysis?: string;
};

function formatTitle(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return `Nifty and Bank Nifty Analysis for ${isoDate}`;
  const formatted = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(d);
  return `Nifty and Bank Nifty Analysis for ${formatted}`;
}

function mapDay(isoDate: string, raw: SensibullDayRaw): PriorDayAnalysis {
  return priorDayAnalysisSchema.parse({
    date: isoDate,
    title: formatTitle(isoDate),
    chart: String(raw.chart ?? ""),
    openInterest: String(raw.open_interest ?? ""),
    pcr: String(raw.pcr ?? ""),
    participantOptionsData: String(raw.fii_option ?? ""),
    fiiFuturesData: String(raw.fii_futures_data ?? ""),
    fiiStockData: String(raw.fii_stock_data ?? ""),
    verdict: String(raw.verdict ?? ""),
    trades: String(raw.trades ?? ""),
  });
}

/**
 * Fetch Sensibull daily Nifty/Bank Nifty analysis and keep the latest N trading days.
 * Server-side only (API CORS is locked to web.sensibull.com).
 */
export async function fetchPriorDayCatalog(limit = DAY_LIMIT): Promise<PriorDayCatalog> {
  const safeLimit = Math.max(1, Math.min(limit, 20));
  const url = `${SENSIBULL_KLRHM_URL}?limit=${safeLimit}`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Origin: "https://web.sensibull.com",
      Referer: "https://web.sensibull.com/",
    },
    // Cache at the Next data cache for 5 minutes when used from RSC / route handlers.
    next: { revalidate: 300 },
  });

  if (!res.ok) {
    throw new Error(`Sensibull prior-day fetch failed (${res.status})`);
  }

  const body = (await res.json()) as {
    success?: boolean;
    payload?: SensibullDayRaw[];
  };

  if (!Array.isArray(body.payload)) {
    throw new Error("Sensibull response missing payload array");
  }

  const sorted = [...body.payload]
    .filter((entry): entry is SensibullDayRaw & { date: string } => typeof entry?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, safeLimit);

  const days: PriorDayAnalysis[] = [];
  for (const entry of sorted) {
    try {
      days.push(mapDay(entry.date, entry));
    } catch {
      // skip malformed day payloads
    }
  }

  if (days.length === 0) {
    throw new Error("Sensibull response contained no valid prior-day entries");
  }

  return priorDayCatalogSchema.parse({
    updatedAt: new Date().toISOString(),
    source: "sensibull",
    days,
  });
}
