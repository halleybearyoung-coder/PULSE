/**
 * Free lookups Overview can use straight from the browser (no keys, no billing):
 *  - Wikipedia, for facts about people, places, things and history
 *  - GDELT, an index of news articles, for recent news (best effort: it's rate-limited)
 *  - Open-Meteo, for weather
 * Used when Google Search (grounding through Gemini) isn't available on the Firebase project.
 */
import type { SearchInfo } from '../types';

const get = async <T,>(url: string, ms = 9000): Promise<T> => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
};

const NEWSY = /\b(news|today|tonight|yesterday|latest|recent|this (week|month|year)|happen(ed|ing)|update|score|won|election|announce|release[sd]?|stock|price)\b/i;

export async function freeSearch(query: string): Promise<{ text: string } & SearchInfo> {
  const q = query.trim().slice(0, 200);
  const [wiki, news] = await Promise.all([wikipedia(q).catch(() => []), NEWSY.test(q) ? gdelt(q).catch(() => []) : Promise.resolve([])]);
  const parts: string[] = [];
  if (wiki.length) parts.push('From Wikipedia:\n' + wiki.map((w) => `- ${w.title}: ${w.extract}`).join('\n'));
  if (news.length) parts.push('Recent news articles (headline, site, date):\n' + news.map((n) => `- ${n.title} (${n.domain}, ${n.date})`).join('\n'));
  return {
    text: parts.join('\n\n') || 'Nothing found.',
    sources: [...wiki.map((w) => ({ title: `Wikipedia: ${w.title}`, uri: w.url })), ...news.map((n) => ({ title: n.domain, uri: n.url }))].slice(0, 8),
  };
}

async function wikipedia(q: string) {
  const found = await get<{ query?: { search?: { title: string }[] } }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=3&srsearch=${encodeURIComponent(q)}`,
  );
  const titles = (found.query?.search ?? []).map((r) => r.title);
  const pages = await Promise.all(
    titles.map((t) =>
      get<{ title: string; extract?: string; content_urls?: { desktop?: { page?: string } } }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t.replace(/ /g, '_'))}`).catch(() => null),
    ),
  );
  return pages
    .filter((p): p is NonNullable<typeof p> => !!p?.extract)
    .map((p) => ({ title: p.title, extract: p.extract!.slice(0, 900), url: p.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title)}` }));
}

async function gdelt(q: string) {
  const words = q.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\b(what|whats|is|are|the|a|an|in|on|of|today|latest|news|happened|happening|recent|about|tell|me)\b/gi, ' ').trim();
  if (!words) return [];
  const data = await get<{ articles?: { title: string; url: string; domain: string; seendate: string }[] }>(
    `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`${words} sourcelang:english`)}&mode=artlist&maxrecords=8&format=json&sort=datedesc&timespan=7d`,
  );
  return (data.articles ?? [])
    .filter((a) => a.url.startsWith('https://'))
    .slice(0, 6)
    .map((a) => ({ title: a.title.slice(0, 200), url: a.url, domain: a.domain, date: a.seendate.replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3') }));
}

const WEATHER: Record<number, string> = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  66: 'freezing rain', 67: 'heavy freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'rain showers', 81: 'heavy showers', 82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'severe thunderstorms with hail',
};

/** Current weather and the next few days, from Open-Meteo. */
export async function weather(place: string, days: number, units: 'fahrenheit' | 'celsius'): Promise<{ text: string } & SearchInfo> {
  const geo = await get<{ results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(place.split(',')[0].trim())}`,
  );
  const at = geo.results?.[0];
  if (!at) throw new Error(`I couldn't find a place called "${place}".`);
  const n = Math.max(1, Math.min(7, Math.round(days) || 3));
  const f = await get<{
    current?: { temperature_2m: number; weather_code: number; wind_speed_10m: number };
    daily?: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${at.latitude}&longitude=${at.longitude}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${n}&temperature_unit=${units}&wind_speed_unit=${units === 'fahrenheit' ? 'mph' : 'kmh'}`,
  );
  const deg = units === 'fahrenheit' ? '°F' : '°C';
  const where = [at.name, at.admin1, at.country].filter(Boolean).join(', ');
  const lines = [`Weather for ${where}:`];
  if (f.current) lines.push(`Now: ${Math.round(f.current.temperature_2m)}${deg}, ${WEATHER[f.current.weather_code] ?? 'unknown'}, wind ${Math.round(f.current.wind_speed_10m)} ${units === 'fahrenheit' ? 'mph' : 'km/h'}.`);
  const d = f.daily;
  if (d) {
    d.time.forEach((day, i) =>
      lines.push(`${day}: ${WEATHER[d.weather_code[i]] ?? 'unknown'}, high ${Math.round(d.temperature_2m_max[i])}${deg}, low ${Math.round(d.temperature_2m_min[i])}${deg}, ${d.precipitation_probability_max[i] ?? 0}% chance of rain or snow.`),
    );
  }
  return { text: lines.join('\n'), sources: [{ title: 'Open-Meteo forecast', uri: `https://open-meteo.com/en/docs#latitude=${at.latitude}&longitude=${at.longitude}` }] };
}
