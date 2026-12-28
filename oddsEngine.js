// oddsEngine.js — Hesabu za odds, overround (vig), fair probability, na value edge

export function impliedProb(odds) {
  const o = Number(odds);
  if (!Number.isFinite(o) || o <= 1) return null;
  return 1 / o;
}

/**
 * Huhesabu overround (vig/margin) ya soko kutoka kwenye orodha ya odds za matokeo yote.
 * Mfano soko la 1X2: [1.80, 3.60, 4.40]
 */
export function analyzeMarketVig(oddsList = []) {
  const probs = oddsList.map(impliedProb);
  if (probs.some((p) => p === null)) {
    return { valid: false, error: "Odds zote lazima ziwe namba kubwa kuliko 1." };
  }

  const totalImplied = probs.reduce((sum, p) => sum + p, 0);
  const overroundPct = (totalImplied - 1) * 100;

  // Fair probabilities kwa njia ya proportional normalization (Shin/basic vig removal)
  const fairProbs = probs.map((p) => p / totalImplied);
  const fairOdds = fairProbs.map((p) => Number((1 / p).toFixed(2)));

  let vigRating = "Chini (Rafiki)";
  if (overroundPct > 10) vigRating = "Juu (Ghali / Angalia bookmaker mwingine)";
  else if (overroundPct > 6) vigRating = "Wastani";

  return {
    valid: true,
    totalImplied: Number(totalImplied.toFixed(4)),
    overroundPct: Number(overroundPct.toFixed(2)),
    vigRating,
    impliedProbsPct: probs.map((p) => Number((p * 100).toFixed(2))),
    fairProbsPct: fairProbs.map((p) => Number((p * 100).toFixed(2))),
    fairOdds
  };
}

/**
 * Linganisha makadirio ya mfumo/takwimu (0..1) na odds za kampuni.
 * edge > 0 inaashiria value (kwa sharti la data ya kuaminika).
 */
export function evaluateValue(modelProb, marketOdds) {
  const pModel = Number(modelProb);
  const implied = impliedProb(marketOdds);
  if (!Number.isFinite(pModel) || pModel <= 0 || pModel >= 1 || implied === null) {
    return { valid: false, error: "Weka modelProb kati ya 0 na 1 (mfano 0.58) na odds > 1." };
  }

  const fairMarketOdds = 1 / implied;
  const edgePct = (pModel - implied) * 100;
  const expectedValuePerUnit = (pModel * Number(marketOdds)) - 1;

  // Fractional Kelly (0.25x) kwa ajili ya tahadhari ya bankroll (si ushauri wa lazima)
  const fullKelly = (pModel * Number(marketOdds) - 1) / (Number(marketOdds) - 1);
  const quarterKellyPct = Math.max(0, fullKelly * 0.25 * 100);

  return {
    valid: true,
    marketOdds: Number(marketOdds),
    impliedProbPct: Number((implied * 100).toFixed(2)),
    fairMarketOdds: Number(fairMarketOdds.toFixed(2)),
    modelProbPct: Number((pModel * 100).toFixed(2)),
    edgePct: Number(edgePct.toFixed(2)),
    expectedValuePct: Number((expectedValuePerUnit * 100).toFixed(2)),
    quarterKellyStakePct: Number(quarterKellyPct.toFixed(2)),
    signal: edgePct >= 4 ? "VALUE" : edgePct <= -4 ? "OVERPRICED / TRAP" : "NEUTRAL"
  };
}

/**
 * Jumla ya odds za mkeka (accumulator) na hatari ya idadi ya mechi.
 */
export function summarizeSlip(legs = []) {
  const validLegs = legs.filter((l) => Number(l.odds) > 1);
  const totalOdds = validLegs.reduce((acc, l) => acc * Number(l.odds), 1);
  const combinedImpliedPct = validLegs.length
    ? validLegs.reduce((acc, l) => acc * (1 / Number(l.odds)), 1) * 100
    : 0;

  return {
    count: validLegs.length,
    totalOdds: Number(totalOdds.toFixed(2)),
    combinedImpliedPct: Number(combinedImpliedPct.toFixed(2))
  };
}
