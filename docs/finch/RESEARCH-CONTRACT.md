# FlowCredit operating research on Finch

This package configures the question-first research service implemented in the working copy. Deployment and a real Finch connection test are pending. Sample files use synthetic data.

## Publisher configuration

| Setting | Value |
| --- | --- |
| Suggested title | FlowCredit · AI Compute Business Research |
| Invocation | POST {DEPLOYED_BASE_URL}/api/v1/research |
| Authentication | Bearer credential configured privately in Finch |
| Content type | application/json |
| Input schema | agent/contracts/finch-research-input.schema.json |
| Output schema | agent/contracts/finch-research-output.schema.json |
| Schema discovery | GET {DEPLOYED_BASE_URL}/api/v1/research/schema |
| Health | GET {DEPLOYED_BASE_URL}/health |
| Readiness | GET {DEPLOYED_BASE_URL}/ready |
| Human interface | {DEPLOYED_BASE_URL}/chat |
| JSON response content | data.answer, with structured findings in data |
| Encoded input/response limit | 65,536 bytes each |
| Default server deadline | 30 seconds |

Replace {DEPLOYED_BASE_URL} after verifying the deployed service. The existing credit-risk listing uses a different input/output contract. Activate research by updating the invocation URL and both schemas together, or registering a separate research listing.

## Minimal invocation

~~~http
POST /api/v1/research
Authorization: Bearer <PRIVATE_SERVICE_CREDENTIAL>
Content-Type: application/json
~~~

~~~json
{
  "company": "CoreWeave",
  "period": "2026-09-30",
  "question": "收入增长有没有转化成经营现金流？",
  "modelConsent": false
}
~~~

The service scopes public facts by requested report period and returns an assessment, available evidence, competing explanations and one next evidence request. Group disclosures alone may leave the question unresolved. An unavailable source returns a report marked needs-evidence.

For operating ledgers use finch-research-test-input.json. Its companion finch-research-test-output.example.json is an offline synthetic example. Monetary amounts are integer USD cents. The partial-analysis status describes calculations from supplied records.

## Result fields

| Field | Meaning |
| --- | --- |
| data.answer | User-readable research report |
| data.status | needs-evidence or partial-analysis |
| data.evidence | Public facts with reporting and filing dates when available |
| data.operatingLedgers | Revenue, collections and capacity calculations when supplied |
| data.hypotheses | Supported, weakened or unresolved explanations |
| data.nextEvidence | One selected follow-up request |
| data.researchId, data.revision | Optional tracked-study identity and saved revision |
| data.comparison, data.cohortComparison | Changes to hypotheses and later receipts of prior invoices |

Success returns one canonical envelope with ok, apiVersion, schemaVersion, requestId, timestamp and data. The research schemaVersion is flowcredit.business-research/v0.1. Empty evidence arrays remain present. HTTP errors return error.code, error.message and error.details. Input schema validation is followed by semantic checks for date validity, period alignment, safe arithmetic and revision consistency.

Optional modelConsent=true permits a configured model to choose a candidate evidence request. The service submits the question and candidate descriptions to the provider. All ledger figures and hypothesis statuses come from deterministic calculations.

## Continuing research

Clients can submit a private random version-4 UUID as researchId, together with expectedRevision=0 initially. Use the returned revision for the next request. Repeat the company and question, and provide a nondecreasing exact report date with complete current ledgers.

GET /api/v1/research/{researchId} returns saved history through the Bearer gate. Configure FC_RESEARCH_HISTORY_DIR on a private persistent single-writer volume. Stale revisions are rejected. Each study permits up to 20 snapshots and 900,000 bytes of history; the per-invocation response limit also applies.

The direct research endpoint accepts Idempotency-Key (1–128 URL-safe characters). Reusing a key with the same body replays the original logical result without saving another research revision. A different body under the same key returns HTTP 409. The store is process-local; after restart load tracked history to check the latest saved revision before retrying. The existing /api/v1/assess compatibility wrapper also supports idempotency and accepts a JSON-string research envelope. This package targets /api/v1/research.

## Browser deployment

The Docker image includes the generated chat page. A hosted browser session also needs gateway authentication that supplies the service credential for authorized requests. The page itself does not prompt for or store the Bearer key. Verify the browser gateway before advertising the human interface. Direct Finch API calls use the privately configured Bearer credential.

## Activation checks

1. Deploy this revision to HTTPS with private Bearer credentials and a persistent research-history volume.
2. Verify health/readiness and schema discovery. Confirm unauthenticated research calls receive 401.
3. Upload both research schemas and configure the research invocation URL in Finch.
4. Run the minimal example and synthetic-ledger example from Finch. Check the visible answer and returned schema.
5. Submit a tracked revision, restart the service and load the same study before submitting a follow-up.

Local schema and in-process route tests establish implementation compatibility. A real Finch connection test establishes the configured marketplace integration.
