# Hi!Town — Consumer PWA

**Shop Local. Live Local.** · **Beli Lokal. Sokong Lokal.** · **好东西，就在身边。**

Hi!Town is a mobile-first B2C Progressive Web App (PWA) for local commerce and neighborhood discovery in Malaysian towns, starting with **Batu Pahat, Johor**.

> **Architecture Boundary:** Hi!Town is strictly a B2C consumer app. All merchant dashboards, POS, and inventory live inside the separate **Niaga AI App**, bridged via the signed **Hi!Town × Niaga AI Integration API v1.1** (`src/lib/niaga-client.ts`) and webhook receiver (`/api/webhooks/niaga-ai/inquiry-status`). There are no online payment gateways, wallets, or consumer self-cancel flows in MVP.

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure `.env.local`
Copy `.env.example` to `.env.local` and fill in your Supabase keys from `https://fgbjokhxdhbrcdlxeuhw.supabase.co`:

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_SUPABASE_URL=https://fgbjokhxdhbrcdlxeuhw.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
# Server-side only — NEVER expose to the browser
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>

NIAGA_AI_MODE=mock
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Note:** Even before Supabase credentials are entered, Hi!Town runs end-to-end locally using the typed Batu Pahat demo dataset (`src/data/batu-pahat-seed.ts`) and mock Niaga AI v1.1 adapter (`src/lib/niaga-client.ts`).

### 3. Run Supabase Migrations & Seed Data
Apply the SQL files in order via the **Supabase SQL Editor** or **Supabase CLI**:

1. `supabase/migrations/202611280001_initial_schema.sql` — All 14 Hi!Town tables (`towns`, `categories`, `merchants`, `outlets`, `products`, `product_option_groups`, `product_options`, `consumer_profiles`, `inquiries`, `inquiry_items`, `inquiry_status_history`, `inquiry_delivery_jobs`, `webhook_events`, `sync_state`).
2. `supabase/migrations/202611280002_rls_policies.sql` — Strict Row Level Security policies (read-only public catalog cache; guest inquiries strictly verified server-side via SHA-256 `guest_access_token_hash`).
3. `supabase/seed.sql` — Realistic Batu Pahat demo shops, outlets, products (integer `price_sen`), and option groups.

Or with Supabase CLI:
```bash
supabase link --project-ref fgbjokhxdhbrcdlxeuhw
supabase db push
psql "$DATABASE_URL" -f supabase/seed.sql
```

### 4. Run Locally
```bash
npm run dev
```
Open `http://localhost:3000` (best viewed in mobile viewport, ~390px wide, or installed as a PWA).

---

## Key Flows Implemented
- **5-Tab Persistent Bottom Navigation:** Home (`/`), Explore (`/explore`), Deals (`/deals`), Requests (`/requests`), Me (`/me`).
- **Instant 3-Language Support:** `EN | BM | 中文` switcher across all UI copy, catalog labels, and mapped Niaga AI error codes.
- **Outlet Catalog & Customization Modal (`/m/[merchantId]?outlet=[outletId]`):** Status badges separating `is_open` vs `accepting_inquiries` (`Open` vs `Pre-order`), integer `price_sen` formatted as `RM X.XX`, option groups keyed by stable `group_id` & `option_id`, and sticky `#003D2B` Floating Request Bar.
- **Guest Inquiry Submission (`/request/new`):** Single-outlet request list, estimated subtotal disclaimer, `Self-Pickup` vs `Merchant Delivery` (`merchant_quote`), `+60` validation, versioned PDPA notice (`2026-11-v1`) separate from marketing opt-in, and client-generated `Idempotency-Key` + `hitown_inquiry_id`.
- **Secure Tracking & Direct Contact (`/requests/[inquiryId]`):** Protected by unguessable 256-bit `guest_access_token` (SHA-256 hashed server-side), live status timeline with monotonic `status_version`, one-tap WhatsApp & Call buttons, and mock-mode status simulation.
- **Webhook Receiver:** `POST /api/webhooks/niaga-ai/inquiry-status` with HMAC-SHA256 verification, `event_id` deduplication, and monotonic `status_version` enforcement.
