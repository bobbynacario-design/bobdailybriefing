// Shared by the private tab and the public Sports briefing.
(function (root) {
  'use strict';
  const trust = root.SportsTrust;
  const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const note = text => '<div class="decision-stat-note sports-market">' + escape(text) + '</div>';
  const title = text => '<div class="sports-panel-title">' + escape(text) + '</div>';
  const share = (right, n) => n ? right + '/' + n + ' (' + (right * 100 / n).toFixed(1) + '%)' : '—';

  function prices(m) {
    const p = m.market.pHome;
    // Retain the direction when a 50.2% probability would round to 50%.
    const home = Math.round(p * 100) === 50 ? Math.round(p * 1000) / 10 : Math.round(p * 100);
    const away = Math.round((100 - home) * 10) / 10;
    return { home, away, team: p === .5 ? null : p > .5 ? m.home : m.away, pct: Math.max(home, away) };
  }

  const games = (right, n) => right + ' of ' + n + ' games (' + Math.round(right * 100 / n) + '%)';

  // Two plain lines above the main figures, on the same games throughout. The
  // public page passes bookmaker: false and never names one.
  function summary(j, { bookmaker = true } = {}) {
    const g = j.gameDay;
    if (!g?.picks) return '';
    const p = bookmaker && g.quoted ? g.paired : null;
    const n = p ? g.quoted : g.picks;
    return note('On the day of the game, our model picked the winner in ' + games(p ? p.formCorrect : g.correct, n) +
        (p ? '. The bookmaker’s favourite won ' + g.marketCorrect + ' (' + Math.round(g.marketCorrect * 100 / n) + '%).' : '.')) +
      note('Our first pick, often made weeks earlier, was right in ' + (p ? p.firstCorrect : g.firstCorrect) +
        ' of the same games (' + Math.round((p ? p.firstCorrect : g.firstCorrect) * 100 / n) + '%).');
  }

  // Everything else about the scoring sits behind one line until it is opened.
  function fold(html) {
    return html ? '<details class="sports-more"><summary>All the statistics</summary>' + html + '</details>' : '';
  }

  function gameDay(j, { bookmaker = true } = {}) {
    const g = j.gameDay, t = j.trial;
    let html = '';
    if (g?.n) {
      html += title('Game day · final 24 hours');
      if (g.picks) html += note('Game day ' + share(g.correct, g.picks) + ' · first pick ' +
        share(g.firstCorrect, g.picks) + ' on the same games.');
      html += note('Brier ' + g.brier + ' across ' + g.n + ' forecasts · ' + (g.n - g.picks) +
        ' too close to call.' + (g.legacy ? ' Includes ' + g.legacy + ' historical observations.' : ''));
      const p = bookmaker && g.paired;
      if (p?.n) {
        if (g.quoted) html += note('Same refresh · ' + g.quoted + ' games with three directional picks. First pick ' +
          share(p.firstCorrect, g.quoted) + ' · game day ' + share(p.formCorrect, g.quoted) +
          ' · bookmaker ' + share(g.marketCorrect, g.quoted) + '.');
        html += note('Matched Brier on ' + p.n + ' games including toss-ups · first ' + p.firstBrier +
          ' · game day ' + p.formBrier + ' · bookmaker ' + p.marketBrier + '. Lower is better.');
      }
    }
    if (t) {
      html += title('45-day margin trial · ' + t.n + '/' + t.target);
      html += note('Both models covered ' + t.n + ' of ' + t.eligible + ' eligible games. Current form still sets the published picks.');
      if (t.n) {
        for (const [name, s] of [['Current form', t.form], ['45-day margin', t.margin]]) {
          html += note(name + ' · Brier ' + s.brier + ' · log loss ' + s.logLoss + ' · picks ' + share(s.correct, s.picks));
        }
        if (bookmaker && t.market?.n) html += note('Matched Brier on ' + t.market.n + ' games · form ' + t.market.form +
          ' · margin ' + t.market.margin + ' · bookmaker ' + t.market.quote);
      }
      if (t.range) html += note('95% interval for the Brier difference (margin minus form) ' + t.range.join(' to '));
      if (t.decision !== 'collecting') html += note(t.decision === 'review' ?
        'The trial meets the review criteria. Review before switching.' : 'Keep current form and extend the evaluation.');
    }
    const k = j.market;
    if (bookmaker && k?.favorites) html += note('Last pre-tip quote · bookmaker ' + share(k.marketCorrect, k.favorites) +
      ' · first pick ' + share(k.modelCorrect, k.favorites) + '. Even prices excluded. Observation times may differ.');
    return html;
  }

  function tennisLead(mod, date, now = Date.now()) {
    const j = mod.projectionJournal, picks = new Map();
    let html = '';
    if (j?.decisive && j.resolved) {
      html += title('Moderate and Strong · tennis');
      html += note((j.decisiveCorrect == null ? j.decisiveAccuracy + '% correct' : share(j.decisiveCorrect, j.decisive) + ' correct') +
        ' · ' + j.decisive + ' of ' + j.resolved + ' forecasts (' + Math.round(100 * j.decisive / j.resolved) +
        '% coverage). All forecasts ' + j.accuracy + '% correct.');
    }
    if (!trust.freshness(mod, now).current) return html;
    for (const tier of Object.values(mod.tiers || {})) {
      for (const event of [tier?.current, tier?.next, ...(tier?.live || [])]) {
        for (const draw of Object.values(event?.draws || {})) {
          for (const round of draw?.rounds || []) for (const m of round.matches || []) {
            if (!m.id || m.status !== 'SCHEDULED' || !(Date.parse(m.date) > now) ||
                !['Strong', 'Moderate'].includes(m.proj?.tag)) continue;
            const opponent = m.players?.find(p => p.name !== m.proj.favorite);
            if (opponent) picks.set(m.id, { m, opponent, event });
          }
        }
      }
    }
    const list = [...picks.values()].sort((a,b) => Date.parse(a.m.date) - Date.parse(b.m.date));
    if (list.length) html += title('Upcoming Moderate and Strong picks') + list.slice(0, 5).map(({m, opponent, event}) =>
      note(m.proj.favorite + ' ' + m.proj.favPct + '% vs ' + opponent.name + ' · ' + m.proj.tag + ' · ' + event.name + ' · ' + date(m.date))).join('');
    return html;
  }

  function tennisExclusions(j) {
    return (j.notPlayed ? note(j.notPlayed + (j.notPlayed === 1 ? ' pick is' : ' picks are') + ' excluded after a change of players.') : '') +
      (j.identityUnverified ? note(j.identityUnverified + ' awaiting player verification.') : '') +
      (j.timingExcluded ? note(j.timingExcluded + ' predictions excluded because pre-start timing was unverified.') : '');
  }

  function history(m, date) {
    if (!m.firstPick) return '';
    const first = m.firstPick;
    const changed = m.projection?.favorite && first.team !== m.projection.favorite;
    return note((changed ? 'Favorite changed · ' : '') + 'First pick ' + first.team + ' ' + first.pct + '% · ' + date(first.at) +
      (m.gameDayAt ? ' · Game day ' + date(m.gameDayAt) : ''));
  }

  root.SportsForecast = { prices, summary, fold, gameDay, tennisLead, tennisExclusions, history };
})(globalThis);
