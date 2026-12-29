-- MedAI Report Analyzer — Supabase PostgreSQL Schema & Row Level Security
-- Run this script once in your Supabase Dashboard: SQL Editor -> New Query -> Run.
--
-- Auth & Security Setup (choose ONE):
--   Option A (Recommended): Add your server-only SUPABASE_SERVICE_ROLE_KEY in
--     AI Studio Settings -> Secrets. The Express server verifies Firebase ID tokens
--     and enforces owner/admin permissions before writing to Supabase.
--   Option B (Direct Client with RLS): Enable Firebase Auth as a Third-Party Auth
--     provider in Supabase Dashboard -> Authentication -> Sign In / Providers -> Third-Party Auth
--     so the JWT policies below match auth.jwt() ->> 'sub' to the signed-in user UID.

create table if not exists public.user_profiles (
  uid text primary key,
  display_name text not null check (char_length(display_name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 254),
  consent_acknowledged boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.medical_reports (
  id text primary key,
  report_code text not null unique check (report_code ~ '^MED-[0-9]{4}-[A-Z0-9]{4,8}$'),
  owner_id text not null,
  patient_name text not null check (char_length(patient_name) between 1 and 120),
  patient_age integer not null check (patient_age between 0 and 130),
  patient_sex text not null check (patient_sex in ('Female', 'Male', 'Other', 'Prefer not to say')),
  clinical_context text not null default '' check (char_length(clinical_context) <= 1000),
  consent_given boolean not null check (consent_given = true),
  status text not null default 'analyzed' check (status in ('analyzed', 'review_requested', 'reviewed')),
  has_blood_report boolean not null default false,
  has_xray_report boolean not null default false,
  blood_file_name text not null default '' check (char_length(blood_file_name) <= 180),
  xray_file_name text not null default '' check (char_length(xray_file_name) <= 180),
  blood_parameter_count integer not null default 0 check (blood_parameter_count between 0 and 60),
  abnormal_count integer not null default 0 check (abnormal_count between 0 and 60),
  blood_parameters jsonb not null default '[]'::jsonb,
  blood_summary text not null default '' check (char_length(blood_summary) <= 4000),
  xray_quality_status text not null default '' check (char_length(xray_quality_status) <= 40),
  xray_observations jsonb not null default '[]'::jsonb,
  xray_summary text not null default '' check (char_length(xray_summary) <= 4000),
  xray_limitations text not null default '' check (char_length(xray_limitations) <= 2000),
  overall_summary text not null check (char_length(overall_summary) between 1 and 5000),
  priority_review_items jsonb not null default '[]'::jsonb,
  questions_for_doctor jsonb not null default '[]'::jsonb,
  disclaimer text not null check (char_length(disclaimer) between 10 and 1000),
  clinician_notes text not null default '' check (char_length(clinician_notes) <= 2000),
  reviewed_by text not null default '' check (char_length(reviewed_by) <= 128),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medical_reports_has_source check (has_blood_report or has_xray_report)
);

create index if not exists idx_medical_reports_owner_created
  on public.medical_reports (owner_id, created_at desc);

create index if not exists idx_medical_reports_status
  on public.medical_reports (status);

create table if not exists public.audit_logs (
  id text primary key,
  actor_uid text not null,
  actor_email text not null check (char_length(actor_email) between 3 and 254),
  action text not null check (action in (
    'CONSENT_ACCEPTED',
    'REPORT_CREATED',
    'REPORT_VIEWED',
    'PDF_DOWNLOADED',
    'REVIEW_REQUESTED',
    'REVIEW_COMPLETED',
    'REPORT_DELETED'
  )),
  report_id text not null default '' check (char_length(report_id) <= 128),
  details text not null default '' check (char_length(details) <= 300),
  timestamp timestamptz not null default now()
);

create index if not exists idx_audit_logs_timestamp
  on public.audit_logs (timestamp desc);

create index if not exists idx_audit_logs_actor
  on public.audit_logs (actor_uid);

-- Strict Row Level Security (protects patient medical records from anonymous access)
alter table public.user_profiles enable row level security;
alter table public.medical_reports enable row level security;
alter table public.audit_logs enable row level security;

-- Helper: returns true only when the verified JWT email matches the initial admin
create or replace function public.is_medai_admin()
returns boolean
language sql
stable
as $$
  select coalesce(
    (auth.jwt() ->> 'email_verified')::boolean = true
    and (auth.jwt() ->> 'email') = 'yashwanthadk451@gmail.com',
    false
  );
$$;

-- user_profiles policies
drop policy if exists "user_profiles_select_own_or_admin" on public.user_profiles;
create policy "user_profiles_select_own_or_admin"
  on public.user_profiles for select
  using (uid = (auth.jwt() ->> 'sub') or public.is_medai_admin());

drop policy if exists "user_profiles_insert_own" on public.user_profiles;
create policy "user_profiles_insert_own"
  on public.user_profiles for insert
  with check (uid = (auth.jwt() ->> 'sub'));

drop policy if exists "user_profiles_update_own_or_admin" on public.user_profiles;
create policy "user_profiles_update_own_or_admin"
  on public.user_profiles for update
  using (uid = (auth.jwt() ->> 'sub') or public.is_medai_admin())
  with check (uid = (auth.jwt() ->> 'sub') or public.is_medai_admin());

-- medical_reports policies
drop policy if exists "medical_reports_select_own_or_admin" on public.medical_reports;
create policy "medical_reports_select_own_or_admin"
  on public.medical_reports for select
  using (owner_id = (auth.jwt() ->> 'sub') or public.is_medai_admin());

drop policy if exists "medical_reports_insert_own" on public.medical_reports;
create policy "medical_reports_insert_own"
  on public.medical_reports for insert
  with check (
    owner_id = (auth.jwt() ->> 'sub')
    and consent_given = true
    and status = 'analyzed'
  );

drop policy if exists "medical_reports_update_own_or_admin" on public.medical_reports;
create policy "medical_reports_update_own_or_admin"
  on public.medical_reports for update
  using (owner_id = (auth.jwt() ->> 'sub') or public.is_medai_admin())
  with check (
    public.is_medai_admin()
    or (owner_id = (auth.jwt() ->> 'sub') and status = 'review_requested')
  );

drop policy if exists "medical_reports_delete_own_or_admin" on public.medical_reports;
create policy "medical_reports_delete_own_or_admin"
  on public.medical_reports for delete
  using (owner_id = (auth.jwt() ->> 'sub') or public.is_medai_admin());

-- audit_logs policies (append-only: no UPDATE or DELETE policies defined)
drop policy if exists "audit_logs_select_own_or_admin" on public.audit_logs;
create policy "audit_logs_select_own_or_admin"
  on public.audit_logs for select
  using (actor_uid = (auth.jwt() ->> 'sub') or public.is_medai_admin());

drop policy if exists "audit_logs_insert_own" on public.audit_logs;
create policy "audit_logs_insert_own"
  on public.audit_logs for insert
  with check (actor_uid = (auth.jwt() ->> 'sub'));
