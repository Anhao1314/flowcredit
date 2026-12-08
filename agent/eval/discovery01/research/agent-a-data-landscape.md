# Agent A — AI Compute Operator Data Landscape (Discovery 01)

Status: `PUBLIC_DOCUMENTED` (read-only). Scope: what an economic argument can be built on using only
free public filings. No paid APIs, no scraped/paywalled data. Retrieval date: 2026-12-09.
Worked example: CoreWeave Q3 2026 10-Q, accession `0001769628-26-000465`, filed 2026-11-12,
period 2026-09-30 (`crwv-20260930.htm`); FY2025 10-K `0001769628-26-000104`; Q3 earnings 8-K
`0001769628-26-000461` (Ex. 99.1 `coreweave3q26earningspress.htm`).

Status legend: **PF** = public-filed (machine-readable XBRL or audited/reviewed statement line);
**PN** = public-narrative-only (prose, press release, or table not tagged); **NP** = not public.

## Landscape table

| # | Variable | Status | Exact source | Comparability caveat | Evidence value ↔ false inference it tempts |
|---|---|---|---|---|---|
| 1 | Revenue & mix (committed vs on-demand; take-or-pay share) | PF total; **PN** mix | 10-Q Note 2 "Disaggregation of Revenue"; `RevenueFromContractWithCustomerExcludingAssessedTax`. CW: committed = 98% of revenue (Q3 & 9M, both years); on-demand never sized in $ | Only a single 98% ratio, no dollar split. No peer publishes a committed/on-demand revenue split either. Note the asymmetry: "take-or-pay" is widely disclosed on the **buy** side (Alphabet: $924.4B purchase commitments, $802.1B for infrastructure/inventory/energy take-or-pay) but almost never on the **sell** side | Shows revenue is contracted delivery, not spot demand. **False inference:** growth = value creation. 90% of CW's Q3 increase came from *existing* customers' contracted capacity switching on, i.e. delivery of already-signed backlog, not new demand |
| 2 | RPO & duration | PF total; **PN** duration | 10-Q Note 2 "Remaining Performance Obligations"; `RevenueRemainingPerformanceObligation` = $132.3B. Duration only as prose: 36% in first 24 months, 38% months 25–48, remainder months 49–86 | Four different definitions, none interchangeable. MSFT $683B total / $677B "commercial", wtd-avg 2.3 yrs, 30% in 12 mo. Oracle $664B, 13% in 12 mo, buckets 13–36/37–60. Alphabet $567.7B "revenue backlog", and from Q1'26 it *added* contracts with original term ≤1 yr ($16.8B is related-party Crux AI). Amazon discloses a **differently-scoped** figure — ~$578B of commitments from contracts with original term >1 yr only, wtd-avg remaining life 6.1 yrs — and stopped XBRL-tagging it after 2020-06-30. CW's RPO is net of *estimated* variable consideration and includes cancellable contracts | Best forward-revenue evidence in the dataset. **False inference:** RPO = cash. It is undiscounted, unbilled-inclusive, credit-risk-free, up to 86 months out. Direct proof of the gap: "Customer liabilities" on the balance sheet jumped $137M → $1,915M in 9M26 because $1.9B of deferred revenue was reclassified out "as contracts became cancellable" |
| 3 | Capex, PP&E, depreciation, GPU life | PF $; **PN** life | 10-Q Note 5: gross PP&E $64,554M, tech equipment $47,023M, CIP $9,339M, acc. dep. $7,776M (12.0% of gross), net $56,778M; D&A on PP&E $1.9B (Q3) / $4.4B (9M); cash capex 9M $23,558M (`PaymentsToAcquirePropertyPlantAndEquipment`). Life: 10-K policy note — technology equipment **6 years**; changed 5→6 yrs effective 2023-01-01 (2023 expense ↓$20M) | Life is text-only: `PropertyPlantAndEquipmentUsefulLife` returns HTTP 404 for CW, Oracle, MSFT, Amazon, Alphabet — not machine-readable for anyone. Oracle also 6 yrs but discloses "1–6 years" for the class. CW acc. dep. is only 12% of gross because the fleet is new, not because it is long-lived | Enables ROIC/asset-turnover work. **False inference:** capex = invested capital earning a return. $9.3B is CIP not yet in service; a 6-yr GPU life is a management estimate that mechanically flatters near-term margin vs a 4–5 yr view |
| 4 | Operating cash flow & free cash flow | PF components; **FCF is not a filed measure** | 10-Q cash flow statement: OCF 9M $5,638M (`NetCashProvidedByUsedInOperatingActivities`); capex $23,558M → FCF = **−$17,920M** (derived, 2.2x 9M revenue; capex alone = 283% of revenue). No "free cash flow" or EBITDA line anywhere in the 10-Q or 10-K (0 hits); adjusted EBITDA ($2,256M, 62% margin) exists only in the 8-K Ex. 99.1 | Non-GAAP definitions are company-specific and furnished, not filed/audited. OCF is inflated by prepayments/deferred revenue (a financing-like inflow) — peers with no prepayment model are not comparable on OCF margin | Cleanest test of self-funding. **False inference:** OCF = cash earnings. OCF here is partly customer prepayment (working-capital) inflow; OCF is positive while FCF is deeply negative |
| 5 | Debt, leases, interest, maturities, covenants | PF amounts; **NP** covenant levels | 10-Q Note 10: debt carrying $47,505M; operating lease liab. $18,697M; finance lease $649M; principal due 2026 rem. $2,433M / 2027 $10,974M / 2028 $5,479M / 2029 $4,727M / 2030 $4,247M / thereafter $19,645M; total interest exp. $769M Q3, $1,754M 9M (after $230M capitalized); leases not yet commenced $47.4B undiscounted. Covenants: "in compliance with all covenants" — **no thresholds disclosed** | Rate disclosure is partial: only "9%" weighted-avg on short-term OEM paper plus individual coupons (9.00–9.75% seniors, 1.75%/2.875% converts, 8.50% EUR, 13–15% imputed on DCSP). Much debt is non-recourse/SPV with restricted-cash waterfalls → consolidated leverage ratios are not covenant ratios | Drives cost-of-capital and refinancing risk. **False inference:** "in compliance" = ample headroom; or coupon = cost of debt (converts carry option value; OEM and lease imputeds are dearer) |
| 6 | Customer concentration & contract terms | **PN** (anonymized) | 10-Q Note 2: Customer A 24%, Customer B 30% of Q3 revenue (top-two 54%); Customer A 33% of 9M. 10-K FY25: top customer 67%, top-two 77% (FY24). Named commitments are prose only: OpenAI "up to ~$6.5B through 2031", Meta "up to ~$21.0B through 2032", Jane Street ~$6.0B. Prepayment 15–25% of TCV (10-K, as of 2025-12-31) | A–D labels are re-mapped period to period ("may represent different customers"). "Up to" commitments are ceilings, not floors. No per-customer TCV, term, or termination-for-convenience terms. Mix shifted sharply: top-1 fell 67%→24% while a *new* #2 arrived at 30%, so 54% of revenue still sits with two names | Tests durability of demand. **False inference:** named mega-customers = de-risked backlog. Several counterparties are simultaneously competitors and suppliers, and 90% of the Q3 revenue increase came from *existing* customers, not new logo wins |
| 7 | GPU utilization / capacity / MW | **PN**, and only outside the 10-Q | Active/contracted power appears **only in the 8-K**: >1.7 GW active (from >850 MW at 2025-12-31), >4.6 GW contracted, >900 MW added, >1.3 GW international, 1.85 GW YE26 target. 10-K: 43 data centers, >850 MW active, ~3.1 GW contracted, 10 DCs/70 MW (2023) → 32/360 MW (2024). 10-Q MW facts exist only for *undelivered* power (453 MW, 354 MW, 78 MW; `crwv:ElectricalPowerAccessNotYetCommenced`, unit `mw`) | **No utilization rate is published by any operator.** "Active power" is undefined (design capacity? energised? billed?). MW ≠ compute: revenue per MW depends on GPU generation mix, contract vintage and price. Point-in-time MW cannot be divided into a period revenue figure without bias | Only volume-side anchor available. **False inference:** MW = revenue capacity; or MW growth = demand. **No utilization disclosure means price×volume cannot be separated anywhere in this sector** |
| 8 | Token volume, inference price, unit cost per token | **NP** | Absent from 10-Q, 10-K and 8-K. Nearest artefacts: "4.8x greater token throughput than GB200 NVL72" (8-K, a *relative* benchmark) and "aggregate token throughput" as a marketing claim. No token count, no $/token, no $/GPU-hour | Zero cross-company comparability; no filer defines a token metric. Third-party trackers (SemiAnalysis/ClusterMAX, GPU price indices) are licence-unclear → **not used** | Would be the core unit-economics variable. **False inference:** any token-cost figure sourced externally is not evidence about a filer — it is a vendor estimate |
| 9 | Power cost / PUE / energy contracts | **PN**, deltas only | 10-Q MD&A gives only *changes*: Q3 utilities & power spend **+$146M** YoY, 9M **+$345M**; rent **+$488M** Q3. No absolute MWh, $/MWh or total power cost. PUE is never quantified — one 10-K sentence says CW "works with partners to track PUE" and is "collecting the necessary PUE data". PPAs are derivative-accounted (10-K policy note); landlord reimbursements are "at actual cost… cannot be quantified" (10-Q Note 8) | Absolute power cost is not derivable. Landlord-reimbursed utilities are outside lease cost and outside the quantified VIE exposure. Scale differs: hyperscalers self-build, CW leases | Needed for gross-margin durability under power inflation. **False inference:** a YoY delta is a unit cost; or PUE is disclosed because it is mentioned |
| 10 | Cost of capital / ROIC inputs | PF components; **NP** blended rate | Risk-free: US Treasury par curve (2026-12-07: 2Y 4.79%, 5Y 4.84%, 10Y 5.01%). Debt cost: CW coupons + OEM 9% + 13–15% imputed leases. Equity beta/ERP: no filed figure. Invested capital: debt $47.5B + operating leases $18.7B + equity $4.0B (book). ROIC denominator must include leases to be honest | No filer discloses a WACC, EVA, or ROIC. Book equity ($4,025M) is tiny vs $66.9B debt+leases, so ROIC is dominated by the lease/debt boundary. Imputed lease rates (13–15%) are the most expensive capital in the stack and are **not** in interest expense | Doable with stated assumptions. **False inference:** interest expense / debt = cost of capital; or ignoring leases because they sit below the EBITDA line |

## What the Q3 2026 10-Q does **not** disclose (explicit gaps)

- **Utilization** (no rate, no GPU-hours sold vs available, no idle capacity).
- **Committed vs on-demand in dollars** — only the 98% revenue share; on-demand revenue is never sized.
- **RPO duration in XBRL** — only the scalar `RevenueRemainingPerformanceObligation`; the 24/48/86-month
  split is untagged prose. No `RevenueRemainingPerformanceObligationExpectedTimingOfSatisfaction*` concept.
- **Cancellable / termination-for-convenience share of RPO.** Only indirect, but decisive, signal:
  "Customer liabilities" went $137M → $1,915M during 9M26 because $1.9B of deferred revenue was
  reclassified out of deferred revenue "as contracts became cancellable during the quarter".
- **MW and utilization in the 10-Q at all** — active/contracted power lives only in the 8-K exhibit; the
  three MW-tagged facts are *undelivered* power, not capacity in service.
- **Absolute power cost, MWh consumed, PUE, $/MWh.** Only YoY deltas.
- **GPU count, GPU generation mix, net book value by cohort.** Blocks cohort-level depreciation analysis.
- **Covenant thresholds** (leverage, DSCR, minimum liquidity) — only the compliance assertion.
- **Blended cost of debt / weighted-average coupon** — only one 9% data point (short-term OEM).
- **Contract duration as of Q3** — the "~5 years weighted-average" figure is a 10-K (2025-12-31) fact.
- **Customer identity for A/B/C/D**, and per-customer TCV, term, or prepayment.
- **Token volume or price**, in any filing.
- No EBITDA, adjusted EBITDA, or free cash flow is *filed* — non-GAAP exists only in the furnished 8-K.
- No segment data: one operating segment, so no inference/mix economics by product line.

## 10 most valuable missing data items (ranked by effect on a valuation argument)

1. **Utilization rate** (sold ÷ available GPU-hours, by cohort). Without it, revenue growth cannot be
   decomposed into price × volume, and "demand" is unobservable.
2. **Committed vs on-demand revenue in dollars** — the 98% ratio hides a possibly large spot book.
3. **Cancellable share of RPO / termination-for-convenience terms** — the difference between $132.3B of
   backlog and a soft order book.
4. **Per-GPU-hour or per-MW-month contract pricing** — the only way to test whether new contracts are
   priced below prior vintages (the central bear case).
5. **Absolute power cost, MWh consumed, and PUE** — determines gross-margin path under energy inflation.
6. **Cohort PP&E and residual values by GPU generation** — needed to judge whether 6 years is defensible.
7. **Covenant thresholds and DSCR by facility** (not just "in compliance").
8. **Blended cost of debt and lease-adjusted cost of capital** — the denominator of every ROIC claim.
9. **Customer-level TCV, term and prepayment** (A–D de-anonymised) — credit quality of the backlog.
10. **Bookings / book-to-bill** — revenue recognised out of RPO vs new RPO added, to detect backlog burn.

## 3 concrete research questions answerable today with public filings

**Q1 — Is growth customer-funded or debt-funded?**
9M26: OCF $5,638M vs capex $23,558M (FCF −$17,920M); financing inflow $21,346M; deferred revenue $10.0B
(current $2,269M + non-current $7,733M) against debt carrying $47,505M. Even if the entire deferred-revenue
balance were cash already received, it covers ~21% of debt — so the capex gap is closed mainly by debt and
equity (NVIDIA $2.0B private placement, $1.0B April placement, $8.2B of 2026 converts), not by customers.
Answerable entirely from the 10-Q cash-flow statement and Note 10.

**Q2 — Do near-term contracted revenues cover rent and interest?**
36% of $132.3B RPO falls in 24 months = $47.6B, i.e. ~$23.8B/yr. Against that: Q3 operating lease cost
$705M (→ ~$2.8B/yr) plus Q4 interest guided at $1.05–1.15B (→ ~$4.4B/yr) = ~$7.2B/yr, or ~30% of near-term
contracted revenue, before $5.9B/yr of D&A and before capex. Caveat: RPO and fixed charges have different
horizons (RPO to 86 months; debt principal to 2031+; leases 7–17 yrs), so this is a coverage *ratio*, not a
maturity match. Answerable from 10-Q Note 2, Note 8, Note 10 and 8-K guidance.

**Q3 — What revenue per MW-year does the model imply, and how fast does it decay as MW lands?**
Annualised Q3 revenue $14.6B ÷ 1.7 GW active = **~$8.6M per MW-year**; at the 1.85 GW YE26 target on the same
revenue it is ~$7.9M. This is the only volume anchor available publicly and it is a *point-in-time* MW
against a *period* revenue — an average-MW denominator would be lower and the ratio higher. Trend requires
the prior 10-K MW (850 MW at 2025-12-31) against FY25 revenue. Answerable by joining the 8-K exhibit to the
10-Q; not answerable from the 10-Q alone.

## Sources used / not used

Used: SEC EDGAR submissions + XBRL companyfacts/companyconcept API (`data.sec.gov`), filing documents under
`sec.gov/Archives` (CW 10-Q/10-K/8-K, Oracle 10-Q, Microsoft 10-Q, Alphabet 10-Q), EDGAR full-text search,
US Treasury daily par yield curve. All are public-domain US government filings/data.

Not used (licence unclear or access denied): `investors.coreweave.com` (HTTP 403 from this environment);
earnings-call transcripts; SemiAnalysis / ClusterMAX ratings; third-party GPU-cloud price trackers; any
broker research. No paywalled or restricted source informs any cell above.