'use strict';
// Victorian distributors' quoted-service labour rates (docs/grounding-phase-h.md,
// H-7c). The AER caps the labour rates each network may charge for quoted
// services in its determination; each network publishes the year's in a price
// list. The figures are captured by hand into reviewed files in
// grounding/manual/, one per series: business hours and after hours.
//   - Powercor, CitiPower and United Energy ("Field") and Jemena ("Field
//     Worker") state their rates excl GST, overheads included.
//   - AusNet publishes no general field worker rate. Its nearest row is
//     "Construction Overhead Install", so the series is named overhead
//     construction, and its sheet does not state a GST basis, so the title
//     says that too. Bob's call, 24 Dec 2026.
//   - 2025-26 is captured for Jemena and AusNet only. The other three no
//     longer link last year's list, so that year stays a gap.
//
// This module is the automated WATCH. Every network links its price list from
// one public page, and the file's name gives the year. Each run reads the page
// and compares it with the capture:
//   - a newer year, or another file for the captured year: "stale";
//   - the same file, with a Last-Modified after the capture's: "stale";
//   - nothing captured: "awaiting publication", naming the list that is out;
//   - a page without a price list link it can read: "blocked".
// It asks for the file's headers only and never downloads it. No list states a
// licence: short quotes with attribution, as for the NSW networks (D-H7b-4),
// and no copy is kept.

const path = require('path');
const { editionOf, capturedEditions, latestOf, once, pageText, status, header, httpDay } = require('./nsw-ans-labour');

// file: the price list's name, with the year in the first group.
const POWERCOR_PAGE = 'https://www.powercor.com.au/news-and-media/blog/pricing';
const NETWORKS = Object.freeze({
  powercor: { publisher: 'Powercor', listingUrl: POWERCOR_PAGE, file: /^Powercor-(\d{4}-\d{2})-Pricing\b.*\.pdf$/i },
  citipower: { publisher: 'CitiPower', listingUrl: POWERCOR_PAGE, file: /^CitiPower-(\d{4}-\d{2})-Pricing\b.*\.pdf$/i },
  united: { publisher: 'United Energy', listingUrl: 'https://www.unitedenergy.com.au/what-we-do/putting-customers-first/affordability',
    file: /^United-Energy-(\d{4}-\d{2})-Pricing\b.*\.pdf$/i },
  jemena: { publisher: 'Jemena', listingUrl: 'https://www.jemena.com.au/electricity/jemena-electricity-network/network-information/',
    file: /^jen-+(\d{4}-\d{2})-.*schedule-of-services.*\.pdf$/i },
  ausnet: { publisher: 'AusNet', listingUrl: 'https://www.ausnet.com/key-documents', file: /Alternative control services (\d{4}-\d{2})\b.*\.xlsx$/i },
});
const ROWS = Object.freeze([
  { network: 'powercor', id: 'powercor_quoted_labour_field', row: 'Field', name: 'Powercor Field', gst: 'excl GST' },
  { network: 'citipower', id: 'citipower_quoted_labour_field', row: 'Field', name: 'CitiPower Field', gst: 'excl GST' },
  { network: 'united', id: 'united_energy_quoted_labour_field', row: 'Field', name: 'United Energy Field', gst: 'excl GST' },
  { network: 'jemena', id: 'jemena_quoted_labour_field_worker', row: 'Field Worker', name: 'Jemena Field Worker', gst: 'excl GST' },
  { network: 'ausnet', id: 'ausnet_quoted_labour_overhead_construction', row: 'Construction Overhead Install', name: 'AusNet overhead construction', gst: 'GST not stated' },
]);
const SERIES = Object.freeze(ROWS.flatMap((r) => [['ordinary', 'business hours'], ['after_hours', 'after hours']].map(([band, when]) => ({
  network: r.network, row: r.row, when, seriesId: r.id + '_' + band, title: r.name + ' labour rate, ' + when + ' (quoted services, ' + r.gst + ')',
}))));

// Every link on the page to this network's price list: [{ href, name, edition }],
// newest edition first. A name whose years do not follow on is not one.
function parseListing(html, network) {
  const net = NETWORKS[network], found = {};
  for (const m of String(html || '').matchAll(/href=\\?"([^"\\]+)\\?"/g)) {
    let href, name;
    try { href = new URL(m[1].replace(/&amp;/g, '&'), net.listingUrl).href; name = decodeURIComponent(new URL(href).pathname.split('/').pop()); } catch (e) { continue; }
    const hit = net.file.exec(name), edition = hit && editionOf(hit[1]);
    if (edition) found[href] = { href, name, edition };
  }
  return Object.values(found).sort((a, b) => (a.edition < b.edition ? 1 : a.edition > b.edition ? -1 : 0));
}

function watcherFor(series) {
  const net = NETWORKS[series.network], who = net.publisher;
  const fix = ' Check the ' + series.row + ' ' + series.when + ' rate and capture it in grounding/manual/' + series.seriesId + '.json.';
  return async function watchVicLabour(ctx) {
    const captured = capturedEditions(path.join(ctx.manualDir || path.join(__dirname, '..', 'manual'), series.seriesId + '.json'));
    const latest = latestOf(captured);
    const lists = parseListing(await once(ctx, net.listingUrl, () => pageText(ctx, net.listingUrl)), series.network);
    if (!lists.length) return status('blocked', net.listingUrl, who + '\'s page has no price list link Daybook can read, so a new price list cannot be checked.');
    const top = lists[0];
    if (!latest) return status('awaiting_publication', top.href, who + ' lists its ' + top.edition + ' prices (' + top.name + '); no figure has been captured from them yet.');
    if (top.edition > latest.edition) return status('stale', top.href, who + ' now lists its ' + top.edition + ' prices (' + top.name + '), which have not been captured.' + fix);
    const same = lists.filter((l) => l.edition === latest.edition), other = same.find((l) => l.href !== latest.url);
    if (other) return status('stale', other.href, who + ' links another file for its ' + latest.edition + ' prices: ' + other.name + '.' + fix);
    if (!same.length) return status('blocked', net.listingUrl, who + '\'s page no longer links its ' + latest.edition + ' prices, so a revision cannot be checked.');
    const modified = httpDay(header(await once(ctx, latest.url, () => ctx.fetch(latest.url, { method: 'HEAD' })), 'last-modified'));
    if (modified && modified > latest.asOf) return status('stale', latest.url, who + ' has revised its ' + latest.edition + ' prices: last modified ' + modified + ', after the capture of ' + latest.asOf + '.' + fix);
    return { observations: [] };
  };
}

// The registry entries (grounding/series.js).
function registryEntries() {
  return SERIES.map((s) => ({
    seriesId: s.seriesId,
    title: s.title,
    capture: 'manual',
    publisher: NETWORKS[s.network].publisher,
    urls: { listing: NETWORKS[s.network].listingUrl },
    licence: '© ' + NETWORKS[s.network].publisher + '. Quoted in part for citation only (Copyright Act 1968); no licence to reproduce is given. Full document: ' + NETWORKS[s.network].listingUrl,
    streams: ['tp_utility'],
    // Annual, from 1 July; the watch turns a series stale on a new price list.
    freshnessDays: 400,
    // The new 2026-31 determination moved rates far more than a usual year:
    // Jemena up $29.82 and $95.42, AusNet up $6.04 and $90.07.
    bounds: s.when === 'after hours' ? { min: 150, max: 550, maxChange: 110 } : { min: 120, max: 300, maxChange: 40 },
    cadenceHours: 12,
    fetch: watcherFor(s),
  }));
}

module.exports = { NETWORKS, SERIES, parseListing, registryEntries };
