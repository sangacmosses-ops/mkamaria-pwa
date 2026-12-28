import { analyzeMarketVig, evaluateValue, summarizeSlip } from "./oddsEngine.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*", // Badilisha iwe URL yako ya Netlify ukishamaliza kujaribu
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS }
  });
}

async function fetchTodaysFixtures(token) {
  if (!token) return { ok: false, fixtures: [], note: "FOOTBALL_DATA_TOKEN haijawekwa." };

  const today = new Date().toISOString().slice(0, 10);
  const url = `https://api.football-data.org/v4/matches?dateFrom=${today}&dateTo=${today}`;

  try {
    const res = await fetch(url, {
      headers: { "X-Auth-Token": token }
    });
    if (!res.ok) {
      return { ok: false, fixtures: [], note: `football-data.org ilirudisha status ${res.status}.` };
    }
    const data = await res.json();
    const matches = (data.matches || []).slice(0, 25).map((m) => ({
      id: m.id,
      competition: m.competition?.name || "Ligi",
      home: m.homeTeam?.name,
      away: m.awayTeam?.name,
      utcDate: m.utcDate,
      status: m.status
    }));
    return { ok: true, fixtures: matches, date: today };
  } catch {
    return { ok: false, fixtures: [], note: "Imeshindwa kuvuta mechi za leo." };
  }
}

function extractOddsFromText(text = "") {
  // Inatafuta mfuatano wa odds za desimali kama 1.85 / 3.40 / 4.20
  const matches = text.match(/\b\d+\.\d{2}\b/g) || [];
  const nums = matches.map(Number).filter((n) => n > 1.01 && n < 50);
  return nums.length >= 2 ? nums.slice(0, 6) : null;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/chat" || request.method !== "POST") {
      return jsonResponse({ error: "Not found" }, 404);
    }

    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: "GEMINI_API_KEY haijawekwa kwenye Worker secrets." }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "JSON batili." }, 400);
    }

    const userMessage = String(body.message || "").trim();
    const image = body.image && body.image.data && body.image.mimeType ? body.image : null;

    if (!userMessage && !image) {
      return jsonResponse({ error: "Tuma ujumbe au screenshot ya mkeka." }, 400);
    }

    // 1. Vuta ratiba halisi ya leo (ikiwa ipo)
    const fixturesData = await fetchTodaysFixtures(env.FOOTBALL_DATA_TOKEN);

    // 2. Hesabu za odds zilizotajwa kwenye ujumbe (kama zipo)
    const detectedOdds = extractOddsFromText(userMessage);
    const vigReport = detectedOdds ? analyzeMarketVig(detectedOdds) : null;
    const slipSummary = detectedOdds
      ? summarizeSlip(detectedOdds.map((o, i) => ({ leg: i + 1, odds: o })))
      : null;

    // Mfano wa kutumia evaluateValue ukipitisha modelProb kwenye request (hiari)
    const valueCheck =
      typeof body.modelProb === "number" && detectedOdds?.[0]
        ? evaluateValue(body.modelProb, detectedOdds[0])
        : null;

    const systemPrompt = `
Wewe ni #mkamariaAi Chat Bot — msaidizi wa uchambuzi wa soka, masoko ya ziada, na usimamizi wa mikeka.
Vinjari vigezo hivi:
- Usitungie mechi, matokeo, tarehe, wala odds ambazo hazipo kwenye data uliyopewa au kwenye picha.
- Kama data ya mechi ya leo haipo kwenye fixtures, sema wazi na tumia ujumbe/picha ya mtumiaji.
- Nenda extra mile: jadili masoko ya ziada (Corners, Cards, HT/FT, Draw No Bet, Combo/Builder, Player/Team Props kama data inaruhusu) pamoja na hatari zake.
- Tumia ripoti ya hesabu za odds (vig/overround, fair odds, slip summary) iliyoambatanishwa kama ipo.
- Ukigawanya au kupunguza mkeka, toa matoleo mawili wazi: Safe/Trimmed na Value/Props.
- Weka tahadhari fupi mwishoni: si ushindi wa 100%, simamia bankroll.
Jibu kwa Kiswahili safi, kifupi, na chenye mpangilio.
`.trim();

    const contextPayload = JSON.stringify({
      fixtures: fixturesData,
      vigReport,
      slipSummary,
      valueCheck
    });

    const parts = [
      { text: `${systemPrompt}\n\nCONTEXT_DATA:\n${contextPayload}\n\nMTUMIAJI:\n${userMessage || "Chambua screenshot hii ya mkeka."}` }
    ];

    if (image) {
      parts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.data
        }
      });
    }

    try {
      const geminiRes = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts }]
          })
        }
      );

      if (!geminiRes.ok) {
        const errText = await geminiRes.text();
        return jsonResponse({ error: `Gemini API error (${geminiRes.status})`, details: errText.slice(0, 300) }, 502);
      }

      const geminiJson = await geminiRes.json();
      const reply =
        geminiJson.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim() || "Sikupata jibu kutoka kwa AI.";

      return jsonResponse({
        reply,
        math: { vigReport, slipSummary, valueCheck },
        fixturesCount: fixturesData.fixtures.length
      });
    } catch {
      return jsonResponse({ error: "Hitilafu wakati wa kuwasiliana na Gemini API." }, 502);
    }
  }
};
