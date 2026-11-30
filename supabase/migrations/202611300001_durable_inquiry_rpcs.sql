-- ============================================================================
-- Hi!Town Durable Inquiry Persistence & Atomic RPC Migration (v1.1 Production)
-- Adds exact raw submission byte storage (`submission_body_raw`), immutable
-- storefront snapshots, monotonic constraints, and single-transaction
-- SECURITY DEFINER RPCs restricted strictly to service_role.
-- NEVER inserts fictional merchant or product seed data.
-- ============================================================================

-- 1. Align consumer_profiles default town_id with underscore convention (batu_pahat)
alter table public.consumer_profiles
  alter column preferred_town_id set default 'batu_pahat';

-- 2. Immutable raw submission body (exact UTF-8 JSON bytes preserved verbatim as TEXT)
--    and storefront snapshots on inquiries
alter table public.inquiries
  add column if not exists submission_body_raw text,
  add column if not exists submission_payload jsonb,
  add column if not exists merchant_name_snapshot text,
  add column if not exists outlet_name_snapshot text,
  add column if not exists contact_channels_snapshot jsonb not null default '{}'::jsonb;

-- 3. Extra choice surcharge column on inquiry_items (OpenAPI v1.1 option pricing)
alter table public.inquiry_items
  add column if not exists extra_choice_surcharge_sen integer not null default 0
    check (extra_choice_surcharge_sen >= 0);

-- 4. Service-role-only sealed guest token column for cold-start idempotent replay
--    (inquiry_delivery_jobs has REVOKE ALL from anon, authenticated)
alter table public.inquiry_delivery_jobs
  add column if not exists guest_token_sealed text;

-- 5. Uniqueness & monotonic audit constraints
create unique index if not exists uq_inquiry_status_history_version
  on public.inquiry_status_history(inquiry_id, status_version);

create unique index if not exists uq_inquiry_delivery_jobs_inquiry
  on public.inquiry_delivery_jobs(inquiry_id);

create unique index if not exists uq_inquiry_delivery_jobs_idempotency
  on public.inquiry_delivery_jobs(idempotency_key);

-- ============================================================================
-- RPC 1: Atomically reserve a new inquiry + items + initial history + delivery job
-- Stores exact raw UTF-8 request body in `submission_body_raw` (TEXT, never re-serialized).
-- Handles concurrent duplicate submissions on idempotency_key / hitown_inquiry_id.
-- ============================================================================
create or replace function public.hitown_reserve_inquiry(
  p_inquiry jsonb,
  p_items jsonb,
  p_guest_token_sealed text default null,
  p_submission_body_raw text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idempotency_key uuid := (p_inquiry->>'idempotency_key')::uuid;
  v_hitown_inquiry_id text := p_inquiry->>'hitown_inquiry_id';
  v_request_body_hash text := coalesce(p_inquiry->>'request_body_hash', '');
  v_existing public.inquiries%rowtype;
  v_sealed text;
  v_inquiry_uuid uuid;
  v_now timestamptz := coalesce((p_inquiry->>'created_at')::timestamptz, timezone('utc', now()));
  v_issued_at timestamptz := coalesce((p_inquiry->>'issued_at')::timestamptz, v_now);
  v_consented_at timestamptz := coalesce((p_inquiry->>'privacy_consented_at')::timestamptz, v_now);
begin
  if p_submission_body_raw is null or length(p_submission_body_raw) = 0 then
    raise exception 'submission_body_raw must be provided' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'at least one inquiry item is required' using errcode = '22023';
  end if;

  -- Check existing by idempotency_key or hitown_inquiry_id first (with row lock)
  select * into v_existing
  from public.inquiries
  where idempotency_key = v_idempotency_key
     or hitown_inquiry_id = v_hitown_inquiry_id
  for update;

  if found then
    if v_existing.idempotency_key = v_idempotency_key
       and v_existing.hitown_inquiry_id = v_hitown_inquiry_id
       and coalesce(v_existing.request_body_hash, '') = v_request_body_hash
       and v_request_body_hash <> '' then
      select guest_token_sealed into v_sealed
      from public.inquiry_delivery_jobs
      where inquiry_id = v_existing.id
      limit 1;

      return jsonb_build_object(
        'outcome', 'idempotent_replay',
        'inquiry_id', v_existing.id,
        'hitown_inquiry_id', v_existing.hitown_inquiry_id,
        'delivery_state', v_existing.delivery_state,
        'guest_token_sealed', v_sealed
      );
    end if;

    return jsonb_build_object(
      'outcome', 'idempotency_conflict',
      'hitown_inquiry_id', v_existing.hitown_inquiry_id
    );
  end if;

  begin
    insert into public.inquiries (
      hitown_inquiry_id,
      niaga_inquiry_id,
      idempotency_key,
      merchant_id,
      outlet_id,
      town_id,
      merchant_name_snapshot,
      outlet_name_snapshot,
      contact_channels_snapshot,
      catalog_version,
      issued_at,
      language,
      request_body_hash,
      submission_body_raw,
      submission_payload,
      customer_name,
      customer_phone_e164,
      fulfillment_mode,
      preferred_pickup_time,
      delivery_area_note,
      customer_note,
      estimated_subtotal_sen,
      currency,
      privacy_notice_version,
      privacy_consented_at,
      marketing_opt_in,
      guest_access_token_hash,
      delivery_state,
      merchant_status,
      status_version,
      customer_visible_note,
      last_error_code,
      created_at,
      updated_at
    )
    values (
      v_hitown_inquiry_id,
      nullif(p_inquiry->>'niaga_inquiry_id', ''),
      v_idempotency_key,
      p_inquiry->>'merchant_id',
      p_inquiry->>'outlet_id',
      p_inquiry->>'town_id',
      nullif(p_inquiry->>'merchant_name', ''),
      nullif(p_inquiry->>'outlet_name', ''),
      coalesce(p_inquiry->'contact_channels', '{}'::jsonb),
      nullif(p_inquiry->>'catalog_version', ''),
      v_issued_at,
      coalesce(nullif(p_inquiry->>'language', ''), 'en'),
      nullif(v_request_body_hash, ''),
      p_submission_body_raw,
      p_inquiry->'submission_payload',
      p_inquiry->>'customer_name',
      p_inquiry->>'customer_phone_e164',
      p_inquiry->>'fulfillment_mode',
      nullif(p_inquiry->>'preferred_pickup_time', ''),
      nullif(p_inquiry->>'delivery_area_note', ''),
      nullif(p_inquiry->>'customer_note', ''),
      (p_inquiry->>'estimated_subtotal_sen')::integer,
      coalesce(nullif(p_inquiry->>'currency', ''), 'MYR'),
      coalesce(nullif(p_inquiry->>'privacy_notice_version', ''), '2026-11-v1'),
      v_consented_at,
      coalesce((p_inquiry->>'marketing_opt_in')::boolean, false),
      p_inquiry->>'guest_access_token_hash',
      coalesce(nullif(p_inquiry->>'delivery_state', ''), 'pending_delivery'),
      coalesce(nullif(p_inquiry->>'merchant_status', ''), 'submitted'),
      coalesce((p_inquiry->>'status_version')::integer, 1),
      nullif(p_inquiry->>'customer_visible_note', ''),
      nullif(p_inquiry->>'last_error_code', ''),
      v_now,
      v_now
    )
    returning id into v_inquiry_uuid;

    insert into public.inquiry_items (
      inquiry_id,
      product_id,
      product_name_snapshot,
      unit_price_sen,
      extra_choice_surcharge_sen,
      quantity,
      selected_options,
      line_subtotal_sen,
      item_note
    )
    select
      v_inquiry_uuid,
      item->>'product_id',
      item->>'product_name_snapshot',
      (item->>'unit_price_sen')::integer,
      coalesce((item->>'extra_choice_surcharge_sen')::integer, 0),
      (item->>'quantity')::integer,
      coalesce(item->'selected_options', '[]'::jsonb),
      (item->>'line_subtotal_sen')::integer,
      nullif(item->>'item_note', '')
    from jsonb_array_elements(p_items) as item;

    insert into public.inquiry_status_history (
      inquiry_id,
      status,
      status_version,
      source,
      customer_visible_note,
      recorded_at
    )
    values (
      v_inquiry_uuid,
      coalesce(nullif(p_inquiry->>'merchant_status', ''), 'submitted'),
      coalesce((p_inquiry->>'status_version')::integer, 1),
      'consumer_submit',
      nullif(p_inquiry->>'customer_visible_note', ''),
      v_now
    )
    on conflict (inquiry_id, status_version) do nothing;

    insert into public.inquiry_delivery_jobs (
      inquiry_id,
      idempotency_key,
      attempt_count,
      state,
      last_http_status,
      last_error_code,
      guest_token_sealed
    )
    values (
      v_inquiry_uuid,
      v_idempotency_key,
      1,
      case
        when coalesce(p_inquiry->>'delivery_state', 'pending_delivery') = 'delivered' then 'delivered'
        when coalesce(p_inquiry->>'delivery_state', 'pending_delivery') = 'delivery_uncertain' then 'uncertain'
        when coalesce(p_inquiry->>'delivery_state', 'pending_delivery') = 'delivery_failed' then 'failed'
        else 'in_flight'
      end,
      null,
      nullif(p_inquiry->>'last_error_code', ''),
      p_guest_token_sealed
    );

    return jsonb_build_object(
      'outcome', 'created',
      'inquiry_id', v_inquiry_uuid,
      'hitown_inquiry_id', v_hitown_inquiry_id,
      'delivery_state', coalesce(nullif(p_inquiry->>'delivery_state', ''), 'pending_delivery')
    );
  exception when unique_violation then
    -- Concurrent race on idempotency_key or hitown_inquiry_id: resolve cleanly
    select * into v_existing
    from public.inquiries
    where idempotency_key = v_idempotency_key
       or hitown_inquiry_id = v_hitown_inquiry_id
    limit 1;

    if found
       and v_existing.idempotency_key = v_idempotency_key
       and v_existing.hitown_inquiry_id = v_hitown_inquiry_id
       and coalesce(v_existing.request_body_hash, '') = v_request_body_hash
       and v_request_body_hash <> '' then
      select guest_token_sealed into v_sealed
      from public.inquiry_delivery_jobs
      where inquiry_id = v_existing.id
      limit 1;

      return jsonb_build_object(
        'outcome', 'idempotent_replay',
        'inquiry_id', v_existing.id,
        'hitown_inquiry_id', v_existing.hitown_inquiry_id,
        'delivery_state', v_existing.delivery_state,
        'guest_token_sealed', v_sealed
      );
    end if;

    return jsonb_build_object(
      'outcome', 'idempotency_conflict',
      'hitown_inquiry_id', coalesce(v_existing.hitown_inquiry_id, v_hitown_inquiry_id)
    );
  end;
end;
$$;

-- ============================================================================
-- RPC 2: Atomically finalize inquiry delivery outcome after upstream Niaga AI call
-- Preserves monotonic status_version and reachable forward states (never regresses).
-- ============================================================================
create or replace function public.hitown_finalize_inquiry_delivery(
  p_hitown_inquiry_id text,
  p_delivery_state text,
  p_niaga_inquiry_id text default null,
  p_merchant_status text default null,
  p_status_version integer default null,
  p_estimated_subtotal_sen integer default null,
  p_contact_channels jsonb default null,
  p_customer_visible_note text default null,
  p_last_error_code text default null,
  p_last_http_status integer default null,
  p_source text default 'consumer_submit'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.inquiries%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_next_status text;
  v_next_version integer;
  v_valid_forward boolean := false;
  v_job_state text;
begin
  select * into v_row
  from public.inquiries
  where hitown_inquiry_id = p_hitown_inquiry_id
  for update;

  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  -- Strictly monotonic status_version + reachable forward status guard
  if p_status_version is not null and p_status_version > v_row.status_version and p_merchant_status is not null then
    v_valid_forward :=
      (v_row.merchant_status = p_merchant_status)
      or (v_row.merchant_status = 'submitted' and p_merchant_status in ('contacted', 'confirmed', 'completed', 'cancelled', 'expired'))
      or (v_row.merchant_status = 'contacted' and p_merchant_status in ('confirmed', 'completed', 'cancelled', 'expired'))
      or (v_row.merchant_status = 'confirmed' and p_merchant_status in ('completed', 'cancelled'));

    if v_valid_forward then
      v_next_status := p_merchant_status;
      v_next_version := p_status_version;
    else
      v_next_status := v_row.merchant_status;
      v_next_version := v_row.status_version;
    end if;
  else
    v_next_status := v_row.merchant_status;
    v_next_version := v_row.status_version;
  end if;

  update public.inquiries
  set
    niaga_inquiry_id = coalesce(nullif(p_niaga_inquiry_id, ''), niaga_inquiry_id),
    delivery_state = case
      when delivery_state = 'delivered' then 'delivered'
      else p_delivery_state
    end,
    merchant_status = v_next_status,
    status_version = v_next_version,
    estimated_subtotal_sen = coalesce(p_estimated_subtotal_sen, estimated_subtotal_sen),
    contact_channels_snapshot = coalesce(p_contact_channels, contact_channels_snapshot),
    customer_visible_note = case
      when v_next_version > v_row.status_version and p_customer_visible_note is not null
        then p_customer_visible_note
      when p_status_version is not null and p_status_version = v_row.status_version and p_customer_visible_note is not null
        then p_customer_visible_note
      else customer_visible_note
    end,
    last_error_code = case
      when delivery_state = 'delivered' or p_delivery_state = 'delivered' then null
      else p_last_error_code
    end,
    updated_at = v_now
  where id = v_row.id;

  if v_next_version > v_row.status_version then
    insert into public.inquiry_status_history (
      inquiry_id,
      status,
      status_version,
      source,
      customer_visible_note,
      recorded_at
    )
    values (
      v_row.id,
      v_next_status,
      v_next_version,
      coalesce(nullif(p_source, ''), 'niaga_sync'),
      p_customer_visible_note,
      v_now
    )
    on conflict (inquiry_id, status_version) do nothing;
  end if;

  v_job_state := case
    when v_row.delivery_state = 'delivered' or p_delivery_state = 'delivered' then 'delivered'
    when p_delivery_state = 'delivery_uncertain' then 'uncertain'
    when p_delivery_state = 'delivery_failed' then 'failed'
    when p_delivery_state = 'requires_review' then 'requires_review'
    else 'in_flight'
  end;

  update public.inquiry_delivery_jobs
  set
    state = v_job_state,
    attempt_count = attempt_count + 1,
    last_http_status = coalesce(p_last_http_status, last_http_status),
    last_error_code = case when v_job_state = 'delivered' then null else p_last_error_code end,
    updated_at = v_now
  where inquiry_id = v_row.id;

  return jsonb_build_object(
    'outcome', 'updated',
    'inquiry_id', v_row.id,
    'hitown_inquiry_id', v_row.hitown_inquiry_id,
    'status_version', v_next_version
  );
end;
$$;

-- ============================================================================
-- RPC 3: Atomically reconcile inquiry status (polling or webhook)
-- Enforces event_id dedup, monotonic status_version, and reachable forward states
-- (including skipped intermediate statuses like submitted -> confirmed -> completed)
-- without inventing synthetic intermediate status_history rows or allowing regressions.
-- ============================================================================
create or replace function public.hitown_apply_inquiry_status(
  p_hitown_inquiry_id text default null,
  p_niaga_inquiry_id text default null,
  p_merchant_status text default 'submitted',
  p_status_version integer default 1,
  p_customer_visible_note text default null,
  p_delivery_state text default 'delivered',
  p_source text default 'niaga_sync',
  p_event_id text default null,
  p_raw_payload jsonb default null,
  p_signature_valid boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.inquiries%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_inserted_event_id text;
  v_valid_transition boolean := false;
begin
  -- Optional webhook event_id deduplication inside the same transaction
  if p_event_id is not null and p_event_id <> '' then
    insert into public.webhook_events (
      event_id,
      event_type,
      signature_valid,
      payload,
      processing_status,
      received_at
    )
    values (
      p_event_id,
      'inquiry.status_updated',
      coalesce(p_signature_valid, false),
      coalesce(p_raw_payload, '{}'::jsonb),
      'received',
      v_now
    )
    on conflict (event_id) do nothing
    returning event_id into v_inserted_event_id;

    if v_inserted_event_id is null then
      return jsonb_build_object('outcome', 'duplicate_event');
    end if;
  end if;

  if p_hitown_inquiry_id is not null and p_hitown_inquiry_id <> '' then
    select * into v_row
    from public.inquiries
    where hitown_inquiry_id = p_hitown_inquiry_id
    for update;
  elsif p_niaga_inquiry_id is not null and p_niaga_inquiry_id <> '' then
    select * into v_row
    from public.inquiries
    where niaga_inquiry_id = p_niaga_inquiry_id
    for update;
  end if;

  if not found then
    return jsonb_build_object('outcome', 'staged_unknown');
  end if;

  -- Reject any version regression
  if p_status_version < v_row.status_version then
    if p_event_id is not null and p_event_id <> '' then
      update public.webhook_events
      set processing_status = 'ignored_stale', processed_at = v_now
      where event_id = p_event_id;
    end if;
    return jsonb_build_object('outcome', 'stale_version');
  end if;

  -- Allow delivery_state recovery (pending_delivery/delivery_uncertain -> delivered)
  -- when remote confirms the same initial status_version without regressing version.
  if p_status_version = v_row.status_version then
    if v_row.delivery_state <> 'delivered' and p_delivery_state = 'delivered' then
      update public.inquiries
      set
        niaga_inquiry_id = coalesce(nullif(p_niaga_inquiry_id, ''), niaga_inquiry_id),
        delivery_state = 'delivered',
        last_error_code = null,
        updated_at = v_now
      where id = v_row.id;

      update public.inquiry_delivery_jobs
      set state = 'delivered', last_error_code = null, updated_at = v_now
      where inquiry_id = v_row.id;

      if p_event_id is not null and p_event_id <> '' then
        update public.webhook_events
        set processing_status = 'processed', processed_at = v_now
        where event_id = p_event_id;
      end if;

      return jsonb_build_object('outcome', 'applied', 'hitown_inquiry_id', v_row.hitown_inquiry_id);
    end if;

    if p_event_id is not null and p_event_id <> '' then
      update public.webhook_events
      set processing_status = 'ignored_stale', processed_at = v_now
      where event_id = p_event_id;
    end if;
    return jsonb_build_object('outcome', 'stale_version');
  end if;

  -- Enforce reachable forward states (supports skipped intermediate statuses on polling,
  -- while strictly rejecting backward regressions or exits from terminal states)
  v_valid_transition :=
    (v_row.merchant_status = p_merchant_status)
    or (v_row.merchant_status = 'submitted' and p_merchant_status in ('contacted', 'confirmed', 'completed', 'cancelled', 'expired'))
    or (v_row.merchant_status = 'contacted' and p_merchant_status in ('confirmed', 'completed', 'cancelled', 'expired'))
    or (v_row.merchant_status = 'confirmed' and p_merchant_status in ('completed', 'cancelled'));

  if not v_valid_transition then
    if p_event_id is not null and p_event_id <> '' then
      update public.webhook_events
      set processing_status = 'ignored_stale', processed_at = v_now
      where event_id = p_event_id;
    end if;
    return jsonb_build_object('outcome', 'invalid_transition');
  end if;

  update public.inquiries
  set
    niaga_inquiry_id = coalesce(nullif(p_niaga_inquiry_id, ''), niaga_inquiry_id),
    merchant_status = p_merchant_status,
    status_version = p_status_version,
    delivery_state = coalesce(nullif(p_delivery_state, ''), 'delivered'),
    customer_visible_note = coalesce(p_customer_visible_note, customer_visible_note),
    last_error_code = null,
    updated_at = v_now
  where id = v_row.id;

  -- Append ONLY the authoritative observed status row (never invent intermediate rows)
  insert into public.inquiry_status_history (
    inquiry_id,
    status,
    status_version,
    source,
    customer_visible_note,
    recorded_at
  )
  values (
    v_row.id,
    p_merchant_status,
    p_status_version,
    coalesce(nullif(p_source, ''), 'niaga_sync'),
    p_customer_visible_note,
    v_now
  )
  on conflict (inquiry_id, status_version) do nothing;

  if coalesce(p_delivery_state, 'delivered') = 'delivered' then
    update public.inquiry_delivery_jobs
    set state = 'delivered', last_error_code = null, updated_at = v_now
    where inquiry_id = v_row.id;
  end if;

  if p_event_id is not null and p_event_id <> '' then
    update public.webhook_events
    set processing_status = 'processed', processed_at = v_now
    where event_id = p_event_id;
  end if;

  return jsonb_build_object('outcome', 'applied', 'hitown_inquiry_id', v_row.hitown_inquiry_id);
end;
$$;

-- Restrict RPC execution strictly to service_role (zero anon/authenticated access)
revoke all on function public.hitown_reserve_inquiry(jsonb, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.hitown_reserve_inquiry(jsonb, jsonb, text, text) to service_role;

revoke all on function public.hitown_finalize_inquiry_delivery(text, text, text, text, integer, integer, jsonb, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.hitown_finalize_inquiry_delivery(text, text, text, text, integer, integer, jsonb, text, text, integer, text) to service_role;

revoke all on function public.hitown_apply_inquiry_status(text, text, text, integer, text, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.hitown_apply_inquiry_status(text, text, text, integer, text, text, text, text, jsonb, boolean) to service_role;
