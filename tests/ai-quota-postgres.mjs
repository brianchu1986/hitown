import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const bin = process.argv[2];
if (!bin) throw new Error("Pass the directory containing initdb, pg_ctl and psql.");
const program = (name) => path.resolve(bin, name + (process.platform === "win32" ? ".exe" : ""));
const temp = fs.realpathSync(os.tmpdir());
const scratch = fs.mkdtempSync(path.join(temp, "hitown-ai07-pg-"));
const data = path.join(scratch, "data");
const log = path.join(scratch, "postgres.log");
const pwfile = path.join(scratch, "test-password");
const password = randomBytes(30).toString("hex");
const migrationDir = path.join(root, "supabase", "migrations");
const native = (name, args, input = "", env = process.env) => new Promise((resolve, reject) => {
  const child = spawn(program(name), args, { env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const stdout = [];
  const stderr = [];
  child.stdout.on("data", (chunk) => stdout.push(chunk));
  child.stderr.on("data", (chunk) => stderr.push(chunk));
  child.on("error", reject);
  // On Windows the server can inherit pg_ctl's pipes after pg_ctl itself exits.
  const starting = name === "pg_ctl" && args.at(-1) === "start";
  child.on(starting ? "exit" : "close", (code) => {
    if (starting) {
      child.stdout.destroy();
      child.stderr.destroy();
    }
    if (code === 0) resolve(Buffer.concat(stdout).toString().trim());
    else reject(new Error(name + " exited " + code + "\n" + Buffer.concat(stderr).toString()));
  });
  child.stdin.on("error", (err) => { if (err.code !== "EPIPE") reject(err); });
  child.stdin.end(input);
});

const port = await new Promise((resolve, reject) => {
  const socket = net.createServer().once("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const portNumber = socket.address().port;
    socket.close((err) => err ? reject(err) : resolve(portNumber));
  });
});
const user = "hi_ai07_test";
const pgEnv = { ...process.env, PGPASSWORD: password, PGOPTIONS: "-c lock_timeout=7000 -c statement_timeout=15000" };
const sql = (text) => native("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(port), "-U", user, "-d", "postgres"], text, pgEnv);
const json = async (query) => JSON.parse(await sql(query));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const time = (day, hh = "12:00:00") => `2026-12-${String(day).padStart(2, "0")}T${hh}Z`;
const admitSql = (id, person, mode, day, { hh, users = 10, global = 25, concurrency = 1, tokens = 500000,
  spend = 0.50, directUser = 60, directGlobal = 500, hold = 12000, cost = 0.0144, lease = 45 } = {}) =>
  `select public.hitown_admit_ai_discovery_v2('${id}', '${person}', '${mode}', ${users}, ${global}, ${concurrency},
    ${tokens}, ${spend}, ${lease}, ${hold}, ${cost}, ${directUser}, ${directGlobal}, 'deepseek','deepseek-flash','${time(day, hh)}');`;
const admit = (id, person, mode, day, options) => json(admitSql(id, person, mode, day, options));
// Hold transaction locks long enough for the other native PostgreSQL sessions to contend.
const contend = (...args) => json("begin; " + admitSql(...args) + " select pg_sleep(0.3); commit;");
const reconcileDirect = (id, person) => sql(`select public.hitown_reconcile_direct_discovery_v2('${id}', '${person}', 'completed', 2, 50);`);
const reconcile = (id, person, status = "completed", unknown = false, input = 200, output = 100, cost = 0.00018) =>
  json(`select public.hitown_reconcile_model_discovery_v2('${id}', '${person}', '${status}', ${input}, ${output}, ${cost}, 1, 50, ${unknown});`);
const paidTotals = (day) => json(`select to_jsonb(t) from public.ai_discovery_daily_totals t where usage_date='${time(day).slice(0, 10)}';`);
const directTotal = async (day) => Number(await sql(`select requests_count from public.ai_discovery_direct_daily_totals where usage_date='${time(day).slice(0, 10)}';`));

try {
  fs.writeFileSync(pwfile, password + "\n", { flag: "wx" });
  await native("initdb", ["-D", data, "-A", "scram-sha-256", "-U", user, "--encoding=UTF8", "--no-locale", "--pwfile", pwfile]);
  fs.unlinkSync(pwfile);
  await native("pg_ctl", ["-D", data, "-l", log, "-o", "-h 127.0.0.1 -p " + port, "-w", "-t", "25", "start"]);
  const [pid] = fs.readFileSync(path.join(data, "postmaster.pid"), "utf8").split(/\r?\n/);
  console.log(`PostgreSQL test cluster ${data}, loopback port ${port}, server PID ${pid}`);

  await sql(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon, service_role;
  `);
  for (const name of fs.readdirSync(migrationDir).filter((name) => /^\d{12}_.*\.sql$/.test(name) && name < "202612050004").sort()) {
    await sql(fs.readFileSync(path.join(migrationDir, name), "utf8"));
  }
  await sql(`insert into auth.users values ('${A}'), ('${B}'), ('${C}'), ('${D}');`);
  const legacy = (id, person, day) => json(`select public.hitown_reserve_ai_discovery_usage(
    '${id}', '${person}', 'deepseek', 'deepseek-flash', 10, 25, 1, 500000, 0.5, 45, '${time(day)}', 5000, 0.004);`);
  assert.equal((await legacy("historical", A, 4)).allowed, true);
  await sql(`select public.hitown_reconcile_ai_discovery_usage('historical', '${A}', 'completed', 750, 100, .000345, 1, 50, '${time(4)}', false);`);
  const historyBefore = await sql("select to_jsonb(u) from public.ai_discovery_usage u where request_id = 'historical';");
  const dayBefore = await paidTotals(4);
  await sql(fs.readFileSync(path.join(migrationDir, "202612050004_ai_separate_direct_discovery_quotas.sql"), "utf8"));
  assert.equal(await sql("select to_jsonb(u) from public.ai_discovery_usage u where request_id = 'historical';"), historyBefore);
  assert.deepEqual(await paidTotals(4), dayBefore);
  assert.equal(await sql(`set role authenticated; set request.jwt.claim.sub = '${A}'; select request_id from public.ai_discovery_usage where request_id = 'historical';`), "historical");
  assert.equal(await sql(`select has_function_privilege('anon', 'public.hitown_admit_ai_discovery_v2(text,uuid,text,integer,integer,integer,bigint,numeric,integer,integer,numeric,integer,integer,text,text,timestamptz)', 'execute')
    or has_table_privilege('authenticated', 'public.ai_discovery_direct_usage', 'select')
    or has_function_privilege('service_role', 'public.hitown_reserve_ai_discovery_paid_internal(text,uuid,text,text,integer,integer,integer,bigint,numeric,integer,timestamptz,integer,numeric)', 'execute');`), "f");

  for (let i = 0; i < 10; i++) {
    assert.equal((await admit("user_paid_" + i, A, "model", 8)).allowed, true);
    await reconcile("user_paid_" + i, A);
  }
  assert.equal((await admit("user_limit", A, "model", 8, { hh: "23:59:30" })).retry_after_seconds, 30);
  const paidAtLimit = await paidTotals(8);
  assert.equal(paidAtLimit.requests_count, 10);
  assert.equal((await admit("after_user_cap", A, "direct", 8)).allowed, true);
  assert.equal((await admit("after_user_cap", A, "promote", 8)).reason, "USER_DAILY_LIMIT");
  await reconcileDirect("after_user_cap", A);
  assert.deepEqual(await paidTotals(8), paidAtLimit);

  for (let i = 0; i < 25; i++) {
    assert.equal((await admit("world_paid_" + i, B, "model", 9, { users: 30 })).allowed, true);
    await reconcile("world_paid_" + i, B);
  }
  assert.equal((await admit("world_limit", A, "model", 9)).reason, "GLOBAL_DAILY_LIMIT");
  assert.equal((await admit("world_direct", A, "direct", 9)).allowed, true);
  await reconcileDirect("world_direct", A);

  const spend = await admit("spent", A, "model", 10, { cost: 0.50 });
  assert.equal(spend.allowed, true);
  await reconcile("spent", A, "failed", true, 0, 0, 0);
  assert.equal((await admit("blocked_by_spend", B, "model", 10)).reason, "GLOBAL_SPEND_CAP");
  assert.equal((await admit("after_spend", B, "direct", 10)).allowed, true);
  await reconcileDirect("after_spend", B);

  const paidRace = await Promise.all([A, B, C].map((person, i) => contend("paid_race_" + i, person, "model", 11, { tokens: 12000 })));
  assert.equal(paidRace.filter((r) => r.allowed).length, 1);
  assert.equal(paidRace.filter((r) => r.reason === "GLOBAL_TOKEN_LIMIT").length, 2);
  assert.equal((await paidTotals(11)).reserved_tokens, 12000);
  const spendRace = await Promise.all([A, B, C].map((person, i) => contend("spend_race_" + i, person, "model", 12, { spend: 0.02 })));
  assert.equal(spendRace.filter((r) => r.allowed).length, 1);
  assert.equal(spendRace.filter((r) => r.reason === "GLOBAL_SPEND_CAP").length, 2);

  const directRace = await Promise.all([A, B, C, D].map((person, i) => contend("direct_race_" + i, person, "direct", 13, { directGlobal: 2 })));
  assert.equal(directRace.filter((r) => r.allowed).length, 2);
  assert.equal(await directTotal(13), 2);
  assert.equal((await admit("direct_per_user", A, "direct", 14, { directUser: 1 })).allowed, true);
  await reconcileDirect("direct_per_user", A);
  assert.equal((await admit("no_direct", A, "direct", 14, { directUser: 1 })).reason, "DIRECT_USER_DAILY_LIMIT");
  assert.equal((await admit("still_model", A, "model", 14)).allowed, true);
  await reconcile("still_model", A);
  await assert.rejects(admit("missing_hold", A, "model", 14, { hold: 0, cost: 0 }), /paid_hold_required/);

  const mixed = await Promise.all([contend("mix_direct", A, "direct", 15), contend("mix_model", A, "model", 15)]);
  assert.equal(mixed.filter((r) => r.allowed).length, 1);
  assert.equal(mixed.filter((r) => r.reason === "USER_CONCURRENCY_LIMIT").length, 1);
  const same = await Promise.all([contend("same_request", C, "direct", 16), contend("same_request", C, "direct", 16)]);
  assert.equal(same.filter((r) => r.allowed && !r.duplicate).length, 1);
  assert.equal(same.filter((r) => r.duplicate).length, 1);
  assert.equal((await legacy("legacy_parallel", C, 16)).reason, "USER_CONCURRENCY_LIMIT");
  const promotions = await Promise.all([contend("same_request", C, "promote", 16), contend("same_request", C, "promote", 16)]);
  assert.equal(promotions.filter((r) => r.allowed && !r.duplicate).length, 1);
  assert.equal(promotions.filter((r) => r.reason === "REQUEST_REPLAY_BLOCKED").length, 1);
  assert.equal((await paidTotals(16)).requests_count, 1);
  assert.equal(await directTotal(16), 1);
  await reconcile("same_request", C, "timeout", true, 2000, 500, 0.0012);
  const partial = await paidTotals(16);
  assert.equal(partial.actual_tokens, 2500);
  assert.equal(partial.retained_tokens, 9500);
  assert.equal(partial.reserved_tokens, 0);
  assert.equal(partial.actual_cost_usd, 0.0012);
  assert.equal(partial.retained_cost_usd, 0.0132);
  assert.equal((await reconcile("same_request", C)).already_reconciled, true);
  assert.deepEqual(await paidTotals(16), partial);
  assert.equal((await legacy("same_request", C, 16)).reason, "REQUEST_REPLAY_BLOCKED");

  assert.equal((await admit("expiry_direct", D, "direct", 17, { lease: 5 })).allowed, true);
  assert.equal((await admit("late_promotion", D, "promote", 17, { hh: "12:00:06" })).reason, "REQUEST_REPLAY_BLOCKED");
  assert.equal((await admit("expiry_model", D, "model", 17, { hh: "12:00:06", lease: 5 })).allowed, true);
  assert.equal((await admit("after_expiry", D, "model", 17, { hh: "12:00:12" })).allowed, true);
  assert.equal((await paidTotals(17)).retained_tokens, 12000);
  const legacyResult = await legacy("rollback_worker", C, 17);
  assert.equal(legacyResult.allowed, true);
  assert.equal(legacyResult.global_daily_tokens, 500000);
  assert.equal(legacyResult.global_daily_spend_usd, 0.5);
  assert.ok(legacyResult.accounted_global_daily_tokens < legacyResult.global_daily_tokens);

  await sql(`begin;
    select set_config('hitown.trusted_server_op', 'on', true);
    insert into public.consumer_profiles (id) values ('${C}');
    commit;`);
  assert.equal((await admit("delete_direct", C, "direct", 18, { concurrency: 2 })).allowed, true);
  assert.equal((await admit("delete_paid", C, "model", 18, { concurrency: 2 })).allowed, true);
  await sql(`select public.hitown_delete_consumer_account('${C}');`);
  assert.equal(await sql("select count(*) from public.ai_discovery_direct_usage where request_id = 'delete_direct';"), "0");
  assert.equal(await sql("select count(*) from public.ai_discovery_usage where request_id = 'delete_paid';"), "0");
  const deleted = await paidTotals(18);
  assert.equal(deleted.requests_count, 1);
  assert.equal(deleted.retained_tokens, 12000);
  assert.equal(deleted.retained_cost_usd, .0144);
  assert.equal(await directTotal(18), 1);
  assert.equal((await admit("auth_delete_direct", D, "direct", 19)).allowed, true);
  await sql(`delete from auth.users where id = '${D}';`);
  assert.equal(await sql("select count(*) from public.ai_discovery_direct_usage where request_id = 'auth_delete_direct';"), "0");
  assert.equal(await directTotal(19), 1);
  const sameUserRace = await Promise.all(["same_user_first", "same_user_second"].map((id) =>
    contend(id, A, "direct", 20, { directUser: 1, concurrency: 2 })));
  assert.equal(sameUserRace.filter((r) => r.allowed).length, 1);
  assert.equal(sameUserRace.filter((r) => r.reason === "DIRECT_USER_DAILY_LIMIT").length, 1);
  console.log("PASS: PostgreSQL multi-session paid/direct caps, shared concurrency, promotion/replay, UTC retry, lease expiry, retained spend, history, permissions, account deletion and legacy rollback.");

  await sql(fs.readFileSync(path.join(migrationDir, "202612050005_ai_runtime_settings.sql"), "utf8"));
  const seed = await json("select settings from public.ai_runtime_settings;");
  assert.equal(seed.publicEnabled, false);
  assert.equal(seed.controlledTesting, true);
  assert.equal(seed.globalDailySpendCapUsd, 0.5);
  assert.deepEqual(await paidTotals(4), dayBefore);
  assert.equal(await directTotal(18), 1);
  assert.equal(await sql(`select has_table_privilege('authenticated','public.ai_runtime_settings','select')
    or has_table_privilege('anon','public.ai_runtime_settings_history','select')
    or has_table_privilege('service_role','public.ai_runtime_settings_history','insert')
    or has_table_privilege('service_role','public.ai_runtime_settings_history','update')
    or has_table_privilege('service_role','public.ai_runtime_settings','update')
    or has_function_privilege('authenticated','public.hitown_update_ai_runtime_settings(bigint,uuid,text,jsonb,bigint,jsonb,boolean)','execute');`), "f");
  const payload = (object) => object === null ? "null" : `'${JSON.stringify(object)}'::jsonb`;
  const write = (expected, next, restore = null, reason = "Isolated runtime verification") =>
    `select public.hitown_update_ai_runtime_settings(${expected}, '${A}', '${reason}',
      ${payload(next)}, ${restore ?? "null"}, ${payload(seed)}, false);`;
  const v3 = (rev, id, person, mode, day, config) => admitSql(id, person, mode, day, config)
    .replace("hitown_admit_ai_discovery_v2(", `hitown_admit_ai_discovery_v3(${rev}, `);
  assert.equal((await legacy("compatible_ai06b_seed", A, 21)).allowed, true);
  await reconcile("compatible_ai06b_seed", A);
  assert.equal((await json(write(1, { ...seed, publicEnabled: true }))).error, "PUBLIC_ACTIVATION_BLOCKED");
  assert.equal((await json(write(1, { ...seed, globalDailySpendCapUsd: 0.500001 }))).error, "DEPLOYMENT_CEILING");
  assert.equal((await json(write(1, { ...seed, model: "unapproved" }))).error, "INVALID_SETTINGS");
  assert.equal((await json(write(1, { ...seed, userDailyLimit: 26 }))).error, "DEPLOYMENT_CEILING");
  const raceWrites = await Promise.all([24, 23].map((limit) => json(write(1, { ...seed, globalDailyLimit: limit }))));
  assert.equal(raceWrites.filter((result) => result.revision === 2).length, 1);
  assert.equal(raceWrites.filter((result) => result.error === "STALE_REVISION").length, 1);
  assert.equal(await sql("select count(*) from public.ai_runtime_settings_history;"), "2");
  assert.equal((await legacy("stale_legacy_ai06b", B, 21)).reason, "SETTINGS_CHANGED");
  assert.equal((await json(v3(2, "in_flight_before_pause", B, "model", 21))).allowed, true);
  const beforeChanges = await paidTotals(21);
  const writer = json("begin; " + write(2, { ...seed, globalDailySpendCapUsd: .01, modelPaused: true }) +
    " select pg_sleep(1.5) /* ai06b_settings_writer */; commit;");
  let writing = false;
  for (let attempt = 0; attempt < 25 && !writing; attempt++) {
    writing = await sql(`select exists(select 1 from pg_stat_activity where pid <> pg_backend_pid()
      and query like '%/* ai06b_settings_writer */%' and wait_event = 'PgSleep');`) === "t";
    if (!writing) await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert(writing, "Observe a writer holding the lock before attempting admission");
  const [save, stale] = await Promise.all([writer, json(v3(2, "racing_stale", A, "model", 21))]);
  assert.equal(save.revision, 3);
  assert.equal(stale.reason, "SETTINGS_CHANGED");
  assert.deepEqual(await paidTotals(21), beforeChanges);
  assert.equal((await json(v3(3, "paused_model", A, "model", 21))).reason, "MODEL_PAUSED");
  assert.equal((await json(v3(3, "paused_direct", A, "direct", 21))).allowed, true);
  assert.equal((await json(v3(3, "paused_direct", A, "promote", 21))).reason, "MODEL_PAUSED");
  await reconcileDirect("paused_direct", A);
  await reconcile("in_flight_before_pause", B, "failed", true, 0, 0, 0);
  assert.equal((await paidTotals(21)).retained_cost_usd, .0144);

  // Force audit insertion to fail inside its transaction. The canonical revision must stay put.
  await sql(`create function public.fixture_reject_audit() returns trigger language plpgsql as
    $$ begin raise exception 'test_audit_write_failed'; end $$;
    create trigger fixture_reject_audit before insert on public.ai_runtime_settings_history
    for each row execute function public.fixture_reject_audit();`);
  await assert.rejects(sql(write(3, { ...seed, globalDailySpendCapUsd: .01 })), /test_audit_write_failed/);
  assert.equal(await sql("select revision from public.ai_runtime_settings;"), "3");
  await sql("drop trigger fixture_reject_audit on public.ai_runtime_settings_history;");
  assert.equal((await json(write(3, { ...seed, globalDailySpendCapUsd: .01 }))).revision, 4);
  assert.equal((await json(v3(4, "retained_blocks_after_resume", A, "model", 21))).reason, "GLOBAL_SPEND_CAP");
  const currentAccounting = await paidTotals(21);
  assert.equal((await json(write(4, null, 1))).revision, 5);
  assert.deepEqual(await json("select settings from public.ai_runtime_settings;"), seed);
  assert.equal(await sql("select operation || ':' || restored_revision from public.ai_runtime_settings_history where revision=5;"), "rollback:1");
  assert.deepEqual(await paidTotals(21), currentAccounting);
  assert.equal(await directTotal(21), 1);
  console.log("PASS: HT-AI06B atomic audit, concurrent writes, stale admission, pause and promotion, lower cap, retained spend, audited rollback and table grants.");
} finally {
  const pidPath = path.join(data, "postmaster.pid");
  if (fs.existsSync(pidPath)) {
    const [, recordedData, , recordedPort] = fs.readFileSync(pidPath, "utf8").split(/\r?\n/);
    if (path.resolve(recordedData) !== data || Number(recordedPort) !== port) throw new Error("Unexpected PostgreSQL process; preserved " + scratch);
    await native("pg_ctl", ["-D", data, "-m", "fast", "-w", "-t", "20", "stop"]);
  }
  if (path.dirname(fs.realpathSync(scratch)) !== temp || !path.basename(scratch).startsWith("hitown-ai07-pg-")) {
    throw new Error("Unexpected scratch path; preserved " + scratch);
  }
  const bytes = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((size, item) =>
    size + (item.isDirectory() ? bytes(path.join(dir, item.name)) : fs.lstatSync(path.join(dir, item.name)).size), 0);
  const removed = bytes(scratch);
  fs.rmSync(scratch, { recursive: true });
  console.log(`Stopped and removed the isolated PostgreSQL cluster (${removed} bytes).`);
}
