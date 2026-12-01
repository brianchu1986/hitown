# Hi!Town (`HT-M02`) ↔ Niaga AI (`HT-M01`) Nationwide Marketplace Contract

This document records the exact integration contract implemented in `brianchu1986/hitown` (`HT-M02`) for coordinating with the Niaga AI backend (`HT-M01`).

## 1. Endpoint & Gateway Security

- **Upstream Endpoint:** `GET /v1/hitown/marketplace-config` (no query parameters allowed)
- **Gateway Route (`hitown-edge-gateway`):** Signed GET allowlisted in `worker/src/index.ts` using identical canonical HMAC-SHA256 headers (`Authorization: Bearer`, `X-Key-Id`, `X-HiTown-Timestamp`, `X-HiTown-Nonce`, `X-HiTown-Signature`) and discovery rate limits.
- **Conditional Revalidation:** Forwards `If-None-Match` and preserves `ETag` and HTTP `304 Not Modified`.
- **Current Live Status (verified 2026-12-01):** `api.niagaai.my` currently returns `404 INVALID_REQUEST` for `/v1/hitown/marketplace-config` (HT-M01 not yet live upstream). Hi!Town gracefully serves the starter Malaysia registry until HT-M01 responds with HTTP `200`, after which authoritative fail-closed expiry rules take effect permanently.

## 2. Expected JSON Schema (`GET /v1/hitown/marketplace-config`)

```json
{
  "config_version": "cfg_2026_12_01_v1",
  "updated_at": "2026-12-01T10:00:00Z",
  "states": [
    {
      "code": "JHR",
      "slug": "johor",
      "name": { "en": "Johor", "bm": "Johor", "zh": "柔佛" },
      "sort_order": 1
    }
  ],
  "towns": [
    {
      "id": "batu_pahat",
      "name": { "en": "Batu Pahat", "bm": "Batu Pahat", "zh": "峇株巴辖" },
      "state": "Johor",
      "state_code": "JHR",
      "status": "active",
      "postcodes": ["83000", "83010"],
      "center_lat": 1.8548,
      "center_lng": 102.9325,
      "sort_order": 1
    }
  ],
  "categories": [
    {
      "id": "coffee-tea",
      "labels": { "en": "Coffee & Tea", "bm": "Kopi & Teh", "zh": "咖啡茶饮" },
      "icon_key": "coffee",
      "accent_color": "#FF6500",
      "sort_order": 1,
      "is_active": true
    }
  ],
  "free_plan_offer": {
    "verified": true,
    "plan_name": "Niaga AI Free Plan",
    "monthly_fee_sen": 0,
    "max_active_outlets": 1,
    "includes_product_management": true,
    "includes_cashier": true,
    "commission_rate_pct": 0,
    "summary": {
      "en": "Start free with 1 active outlet and 0% Hi!Town commission.",
      "bm": "Mula percuma dengan 1 cawangan aktif dan 0% komisen Hi!Town.",
      "zh": "免费起步，包含 1 家活跃门店与 0% Hi!Town 抽成。"
    }
  }
}
```

## 3. Canonical Identifiers & Status Values

### State Codes (13 States + 3 Federal Territories)
Hi!Town accepts standard 3-letter codes, ISO 3166-2:MY numeric codes (`MY-01`..`MY-16`), and lowercase underscore slugs:

| State / Federal Territory | Code | ISO 3166-2:MY | `state_slug` |
| --- | --- | --- | --- |
| Johor | `JHR` | `MY-01` | `johor` |
| Kedah | `KDH` | `MY-02` | `kedah` |
| Kelantan | `KTN` | `MY-03` | `kelantan` |
| Melaka | `MLK` | `MY-04` | `melaka` |
| Negeri Sembilan | `NSN` | `MY-05` | `negeri_sembilan` |
| Pahang | `PHG` | `MY-06` | `pahang` |
| Pulau Pinang | `PNG` | `MY-07` | `pulau_pinang` |
| Perak | `PRK` | `MY-08` | `perak` |
| Perlis | `PLS` | `MY-09` | `perlis` |
| Selangor | `SGR` | `MY-10` | `selangor` |
| Terengganu | `TRG` | `MY-11` | `terengganu` |
| Sabah | `SBH` | `MY-12` | `sabah` |
| Sarawak | `SWK` | `MY-13` | `sarawak` |
| W.P. Kuala Lumpur | `KUL` | `MY-14` | `kuala_lumpur` |
| W.P. Labuan | `LBN` | `MY-15` | `labuan` |
| W.P. Putrajaya | `PJY` | `MY-16` | `putrajaya` |

### Town IDs & Lifecycle Statuses
- **Town ID format:** Lowercase underscore ASCII slugs (`batu_pahat`, `johor_bahru`, `george_town`, `kampung_raja_phg`, `kampung_raja_trg`), normalized via `normalizeTownId()`.
- **Allowed `status` values:** `active`, `coming_soon`, `suspended`.
- **Fail-closed expiry rule:** Once an authoritative Niaga AI configuration has been received (either in memory or persisted in `public.sync_state`), an expired or unreachable upstream config **never** falls back to the starter baseline; suspended towns stay suspended and active towns fail closed until revalidated (`200` or `304`).

### Marketplace Business Category IDs
- **Starter 10-category IDs:** `coffee-tea`, `local-eats`, `bakery`, `groceries`, `fashion-accessories`, `beauty-wellness`, `lifestyle`, `electronics`, `local-services`, `other-businesses`.
- **Authoritative rules:**
  - Newly added dynamic categories from HT-M01 are displayed without a frontend redeploy.
  - An empty (`[]`) or fully deactivated (`is_active: false`) authoritative category registry is respected strictly (`categories = []`) and **never** restores default categories.
  - Database sync updates `public.categories.is_active` without deleting rows so `merchants.category_id` and `products.category_id` foreign keys remain intact.

### Verified Free Plan Offer Gate
- Displayed on `/become-a-merchant` **only** when ALL checks pass in `parseVerifiedFreePlanOffer`:
  - `verified === true` (strict boolean)
  - `enabled !== false`
  - `plan_name`: non-empty string
  - `monthly_fee_sen === 0`
  - `max_active_outlets`: integer `>= 1`
  - `commission_rate_pct === 0`
  - `includes_product_management`: boolean
  - `includes_cashier`: boolean

### Branded Merchant Registration URL
- Default base URL: `https://niagaai.my/niaga_ai/register` (configurable via `NEXT_PUBLIC_NIAGA_AI_REGISTER_URL`).
- Query parameters appended by Hi!Town:
  - `utm_source=hitown`
  - `utm_medium=marketplace`
  - `utm_campaign=merchant_onboarding`
  - `state=<state_slug>`
  - `town=<town_id>`

## 4. Starter 74-Town Dataset Provenance & Licensing

- **Source:** Original hand-authored starter registry in `src/data/malaysia-locations.ts` compiled from public factual Malaysian administrative divisions, Pos Malaysia 5-digit postcode prefixes, and approximate town center coordinates.
- **Licensing:** Project-owned original data with zero third-party copyrighted or copyleft geospatial database imports (no GeoNames or OpenStreetMap database dumps).
- **Non-Exhaustive Scope:** Explicitly treated as a **starter registry** (74 representative Malaysian towns across all 13 states + 3 Federal Territories), **not** exhaustive coverage of every Malaysian town/mukim. Niaga AI's `GET /v1/hitown/marketplace-config` is the authoritative runtime source for adding towns, postcodes, and rollout status changes.

## 5. Coordination Checklist with Codex HT-M01

Before enabling live HT-M01 nationwide rollout:
1. Confirm HT-M01 returns `GET /v1/hitown/marketplace-config` with `config_version`, `ETag`, `304 Not Modified`, `towns[].id`/`state_code`/`status`, `categories[].id`/`labels`/`is_active`, and (if offering RM0 starter tier) strictly verified `free_plan_offer`.
2. Confirm `niagaai.my/niaga_ai/register` accepts `state=<state_slug>` and `town=<town_id>` alongside UTM parameters.
3. Confirm `supabase/migrations/202612010001_nationwide_marketplace_config.sql` is applied in production Supabase (`fgbjokhxdhbrcdlxeuhw`) — verified applied on 2026-12-01.

## 6. Production HT-M01 Activation Sequence (Fail-Closed Cold-Start Protection)

`HITOWN_REQUIRE_AUTHORITATIVE_CONFIG` prevents a cold Worker start from falling back to the starter baseline during simultaneous Supabase and Niaga AI outages:

1. **Pre-HT-M01 (Current State):** `HITOWN_REQUIRE_AUTHORITATIVE_CONFIG="false"` in `wrangler.jsonc`. Hi!Town safely serves the starter Malaysia registry while upstream `GET /v1/hitown/marketplace-config` returns `404`.
2. **Deploy HT-M01 on Niaga AI:** Enable signed `GET /v1/hitown/marketplace-config` on `api.niagaai.my` (`200` + `ETag` + `304`).
3. **Warm & Verify Persistence:** Call `GET https://hitown-pwa.brianchu1986.workers.dev/api/marketplace-config?refresh=1` and verify:
   - Response returns `source: "niaga_live"`, `authoritative: true`, `is_expired: false`, expected towns/categories, and `304` on `If-None-Match`.
   - Production Supabase `public.sync_state` contains `sync_key = 'marketplace_config'` with `last_status = 'succeeded'`, non-null `last_validated_at`, and populated `metadata`.
4. **Enable Strict Fail-Closed Mode:** Update `"HITOWN_REQUIRE_AUTHORITATIVE_CONFIG": "true"` in `wrangler.jsonc` and redeploy `hitown-pwa` (`npm run deploy`).
5. **Post-Activation Guarantee:** Even on a cold Worker isolate where **both** Supabase and Niaga AI are simultaneously unreachable, Hi!Town returns a fail-closed unavailable snapshot (`source: "authoritative_expired"`, `is_expired: true`, all towns `suspended`, `categories: []`, `free_plan_offer: null`) and retries immediately on the next request—never reactivating suspended towns or disabled categories via starter baseline fallback.
6. **Keep Webhooks Disabled:** Leave `HITOWN_WEBHOOKS_ENABLED="false"` until webhook activation is explicitly scheduled.
