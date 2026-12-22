"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const P = require("./scout-paid.js");

const DAY = "2026-12-22", sec = (d) => Date.parse(d + "T00:00:00Z") / 1000;
const job = (over) => Object.assign({title: "Accounting Expert - CPA Required", companyName: "Acme", employmentType: "Contractor", minSalary: 85, maxSalary: 85, currency: "USD", salaryPeriod: "hourly",
  locationRestrictions: [], description: "<p>Evaluate AI-generated answers. Commitment: 10&ndash;20 hours/week. Hold a CPA (or equivalent). 2+ years of experience.</p>",
  pubDate: sec("2026-12-01"), expiryDate: sec("2027-01-30"), applicationLink: "https://himalayas.app/companies/acme/jobs/accounting-expert?utm_source=api"}, over);
const answer = (status, body) => ({ok: status < 400, status, json: async () => body});

test("a listing keeps its own apply link, pay, hours, closing date and what it asks for", () => {
  const v = P.parse(job(), DAY);
  assert.deepEqual([v.id, v.group, v.url, v.pay, v.hours, v.posted, v.closes, v.ai, v.aside], ["acme/accounting-expert", "audit",
    "https://himalayas.app/companies/acme/jobs/accounting-expert?utm_source=api", "US$85 an hour", "10–20 hours a week", "2026-12-01", "2027-01-30", true, ""]);
  assert.deepEqual(v.notes, ["CPA or equivalent", "2+ years’ experience"]);
});

test("only his kind of work, on contract, open to the Philippines, still open and paid enough", () => {
  assert.equal(P.parse(job({title: "Insurance Claims Expert, Liability and Property"}), DAY).group, "claims");
  assert.equal(P.parse(job({title: "Senior Claims Investigation Expert"}), DAY).group, "claims");
  for (const title of ["Medical Biller", "Healthcare Claims Specialist", "VA Claims Specialist", "Litigation Paralegal", "Insurance Actuarial Specialist", "Bookkeeper / CPA", "German Accounting Expert",
    "SOC Manager, Fraud Prevention", "Hedge Fund Specialist", "4C Integrity Auditor", "Finance & Insurance SME - Customer Service Reps"]) assert.equal(P.parse(job({title}), DAY), null, title);
  assert.equal(P.parse(job({locationRestrictions: [{name: "Canada"}]}), DAY), null);
  assert.ok(P.parse(job({locationRestrictions: ["Canada", "Philippines"]}), DAY));
  assert.equal(P.parse(job({employmentType: "Full Time"}), DAY), null);
  assert.equal(P.parse(job({expiryDate: sec("2026-12-21")}), DAY), null);
  assert.ok(P.parse(job({expiryDate: sec(DAY)}), DAY), "open on its closing day");
  assert.equal(P.parse(job({minSalary: 5, maxSalary: 19}), DAY), null);
});

test("only a Himalayas https link is kept", () => {
  for (const applicationLink of ["javascript:alert(1)", "http://himalayas.app/companies/a/jobs/b", "https://himalayas.app.evil.example/companies/a/jobs/b", "https://nothimalayas.app/companies/a/jobs/b", "", null])
    assert.equal(P.parse(job({applicationLink}), DAY), null, String(applicationLink));
});

test("an ad that rules him out in its own words is set aside with the reason", () => {
  const aside = (description, over) => P.parse(job(Object.assign({description}, over)), DAY).aside;
  assert.equal(aside("Location: Remote, US-based. You will need claims experience."), "us");
  assert.equal(aside("Must-Have U.S.-based finance professional."), "us");
  assert.equal(aside("Located in the United States and able to use a phone."), "us");
  assert.equal(aside("Work directly with U.S.-based clients. Paid $85."), "", "US clients are not a US requirement");
  assert.equal(aside("Important: There is no immediate project for this role."), "pool");
  assert.equal(aside("THIS IS AN APPLICATION FOR OUR TALENT POOL."), "pool");
  assert.equal(aside("Working Hours: 40 hours per week."), "full-time");
  assert.equal(aside("Lead the team.", {minSalary: 1700, maxSalary: 2200, salaryPeriod: "monthly"}), "full-time");
});

test("pay reads as the listing gives it, and is never guessed", () => {
  const pay = (over, text) => P.pay(job(over), text || "").label;
  assert.equal(pay({minSalary: 80, maxSalary: 120}), "US$80–120 an hour");
  assert.equal(pay({minSalary: 1700, maxSalary: 2200, salaryPeriod: "monthly"}), "US$1,700–2,200 a month");
  assert.equal(pay({minSalary: 60000, maxSalary: 80000, salaryPeriod: "monthly", currency: "PHP"}), "PHP 60,000–80,000 a month");
  assert.equal(pay({minSalary: null, maxSalary: null, salaryPeriod: "annual"}, "Compensation: $700 per task"), "US$700 a task");
  assert.equal(pay({minSalary: null, maxSalary: null, salaryPeriod: "annual"}, "Competitive"), "");
});

test("the same role listed twice shows once; stated pay first, claims before accounting, then the better paid", () => {
  const v = (title, max, pubDate, slug) => P.parse(job({title, minSalary: max, maxSalary: max, pubDate: sec(pubDate), applicationLink: "https://himalayas.app/companies/acme/jobs/" + slug}), DAY);
  const list = P.shortlist([v("Audit Expert", 90, "2026-12-01", "a"), v("Audit Expert - AI Trainer", 90, "2026-12-05", "b"), v("Accounting Expert | Upto $160/hr", 160, "2026-12-02", "c"), v("Claims Examiner", 30, "2026-12-01", "d"), v("Insurance Expert", null, "2026-12-09", "e")]);
  assert.deepEqual(list.map((x) => x.id), ["acme/d", "acme/c", "acme/b", "acme/e"]);
});

test("a refresh remembers when it first saw a job, and drops one the source says has closed", async () => {
  const kept = P.parse(job(), DAY), other = (slug) => Object.assign({}, kept, {id: "acme/" + slug, title: "Audit Expert " + slug, firstSeen: "2026-12-20"});
  const previous = {startedOn: "2026-12-18", items: [Object.assign({}, kept, {firstSeen: "2026-12-19"}), other("closed"), other("open"), other("unknown"), Object.assign(other("past"), {closes: "2026-12-21"})]};
  const asked = [];
  const next = await P.refresh(previous, async (url) => {
    asked.push(url);
    if (/\/search\?/.test(url)) return answer(200, {jobs: [job(), job({title: "Internal Audit Reviewer", applicationLink: "https://himalayas.app/companies/acme/jobs/new"})]});
    if (/closed$/.test(url)) return answer(410, {});
    if (/unknown$/.test(url)) throw new Error("timeout");
    return answer(200, {job: {}});
  }, DAY);
  assert.deepEqual(next.items.map((v) => [v.id, v.firstSeen]).sort(), [["acme/accounting-expert", "2026-12-19"], ["acme/new", DAY], ["acme/open", "2026-12-20"], ["acme/unknown", "2026-12-20"]]);
  assert.deepEqual([next.ok, next.failed, next.startedOn], [true, 0, "2026-12-18"]);
  assert.ok(asked.every((u) => u.startsWith("https://himalayas.app/jobs/api/")));
  assert.equal(asked.some((u) => /past$/.test(u)), false);
});

test("when the source is down the last list stays, with the time it was really checked", async () => {
  const previous = {startedOn: DAY, checkedAt: "2026-12-21T21:40:00.000Z", items: [Object.assign(P.parse(job(), DAY), {firstSeen: DAY})]};
  const next = await P.refresh(previous, async () => { throw new Error("fetch failed"); }, DAY);
  assert.deepEqual([next.ok, next.items.length, next.checkedAt, next.failed], [false, 1, "2026-12-21T21:40:00.000Z", P.QUERIES.length]);
  assert.match(next.error, /fetch failed/);
});
