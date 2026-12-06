/* gf-core.js - ren utregning for group fund (ingen DOM). Speiler reglene i Stellar_Blockchain.py:
   - telles: native XLM, type payment / path_payment_strict_receive / path_payment_strict_send,
     source_account != fond-wallet, innenfor [start - PRE_GRACE, slutt + POST_GRACE]
   - belop avrundes ned til hele XLM (floor)
   - memo lik fondets memo (case-insensitive, type text) = gyldig; ellers = donasjon (teller mot Top Tier)
   - overfort saldo estimeres = live saldo - alt som kom inn i vinduet (bare hvis < 5000 XLM)  */
(function (root) {
  const COUNTABLE = ['payment', 'path_payment_strict_receive', 'path_payment_strict_send'];
  const PRE_GRACE_MIN = 1, POST_GRACE_MIN = 1, CARRY_MAX = 5000;

  function windowOf(fund) {
    const end = new Date(fund.end).getTime();
    const start = end - (fund.durationHours || 24) * 3600e3;
    const pre = fund.preGraceMinutes != null ? +fund.preGraceMinutes : PRE_GRACE_MIN;
    const post = fund.postGraceMinutes != null ? +fund.postGraceMinutes : POST_GRACE_MIN;   // forlenget ICO: sett postGraceMinutes
    return { start: start - pre * 60e3, end: end + post * 60e3, rawStart: start, rawEnd: end };
  }

  function classify(rec, fund) {
    if (!COUNTABLE.includes(rec.type)) return null;
    if (rec.asset_type !== 'native') return null;
    if (rec.source_account === fund.wallet || rec.from === fund.wallet) return null;
    const w = windowOf(fund), t = new Date(rec.created_at).getTime();
    if (!(t >= w.start && t <= w.end)) return null;
    const tx = rec.transaction || {};
    const memoOk = tx.memo_type === 'text' &&
      String(tx.memo || '').trim().toLowerCase() === String(fund.memo).trim().toLowerCase();
    const raw = parseFloat(rec.amount) || 0;
    return { id: rec.id, from: rec.from || rec.source_account, at: rec.created_at,
             raw, xlm: Math.floor(raw), memo: tx.memo || '', memoType: tx.memo_type || 'none', valid: memoOk };
  }

  function compute(records, fund, liveBalance) {
    const items = records.map(r => classify(r, fund)).filter(Boolean);
    const valid = items.filter(i => i.valid), wrong = items.filter(i => !i.valid);
    const sum = a => a.reduce((s, i) => s + i.xlm, 0);
    const totalValid = sum(valid), totalDon = sum(wrong.filter(i => i.xlm >= 1));
    const incomingRaw = items.reduce((s, i) => s + i.raw, 0);
    let carried = 0;
    if (typeof liveBalance === 'number') {
      const est = liveBalance - incomingRaw;
      carried = (est > 0 && est < CARRY_MAX) ? Math.floor(est) : 0;
    }
    const total = totalValid + totalDon + carried;
    const tt = Number(fund.topTier) || 0;
    return {
      items, totalValid, totalDon, carried, total, tt,
      pct: tt ? Math.min(100, total / tt * 100) : 0,
      reached: tt > 0 && total >= tt, missing: Math.max(0, tt - total),
      wallets: new Set(valid.filter(i => i.xlm >= 1).map(i => i.from)).size,
      nValid: valid.filter(i => i.xlm >= 1).length, nDon: wrong.filter(i => i.xlm >= 1).length,
      last: items.length ? items.map(i => i.at).sort().pop() : null,
    };
  }

  function state(fund, now) {
    const w = windowOf(fund); now = now == null ? Date.now() : now;
    if (now < w.rawStart) return 'upcoming';
    return now <= w.rawEnd ? 'live' : (now <= w.end ? 'closing' : 'ended');
  }

  // 'noon' eller 'afternoon' ut fra slutt-tid i Texas-tid (ICO-er varer 24 t, sa slutt-tiden avgjor slotten)
  function slotOf(fund) {
    try {
      const h = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false })
        .format(new Date(fund.end)) % 24;
      return h < 14 ? 'noon' : 'afternoon';
    } catch (e) { return fund.slot || ''; }
  }

  const api = { compute, classify, windowOf, state, slotOf, COUNTABLE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GFCore = api;
})(typeof self !== 'undefined' ? self : this);
