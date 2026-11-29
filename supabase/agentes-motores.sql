-- Motores del equipo (2026-11-28). Aplicar después de agentes.sql.
-- "▶ Poner a trabajar": la función agentes-ronda arma un resumen con números (sin nombres,
-- teléfonos ni montos sueltos), se lo pasa a un modelo gratis (Groq; OpenRouter de repuesto)
-- y deja las propuestas en age_propuestas. Topes por día para no pasarse nunca de lo gratis.

-- Configuración del equipo: una fila por cuenta (como ali_metas).
create table if not exists public.age_motores (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  groq_activo       boolean not null default true,
  openrouter_activo boolean not null default true,
  modelo_groq       text not null default 'openai/gpt-oss-120b',
  modelo_openrouter text not null default 'meta-llama/llama-3.3-70b-instruct:free',
  tope_dia          integer not null default 60 check (tope_dia between 0 and 300),
  tope_agente       integer not null default 10 check (tope_agente between 0 and 100),
  agente_motor      jsonb not null default '{"gonzalito":"claude"}',  -- quién usa qué ("libre" = Groq/OpenRouter, "claude" = queda pedido para Claude)
  claude            jsonb not null default '{}',                       -- uso de Claude cargado a mano: {sesion, semana, modelo, leido}
  updated_at        timestamptz not null default now(),
  unique (user_id)
);

-- Cuánto usó cada agente cada día (lo escribe solo la función).
create table if not exists public.age_uso (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  dia      date not null,
  agente   text not null,
  motor    text not null,
  pedidos  integer not null default 0,
  tokens   integer not null default 0,
  unique (user_id, dia, agente, motor)
);

-- Rondas programadas (el botón "Programar").
create table if not exists public.age_rondas (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activa     boolean not null default true,
  dias       integer[] not null default '{1,3,5}',   -- 0 = domingo
  hora       text not null default '09:00',          -- hora de Mendoza
  agentes    text[] not null default '{timon,morfi,zonka,sapires,lupita}',
  ultima     timestamptz,
  created_at timestamptz not null default now()
);

-- Claves de los motores. SIN reglas de lectura: nadie las lee desde la app ni el conector,
-- solo la función con la service role. Se guardan con age_guardar_clave().
create table if not exists public.age_claves (
  user_id    uuid not null references auth.users(id) on delete cascade,
  motor      text not null check (motor in ('groq', 'openrouter')),
  clave      text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, motor)
);

alter table public.age_motores enable row level security;
alter table public.age_uso enable row level security;
alter table public.age_rondas enable row level security;
alter table public.age_claves enable row level security;

create policy "propio_select" on public.age_motores for select to authenticated using (user_id = auth.uid());
create policy "propio_insert" on public.age_motores for insert to authenticated with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_update" on public.age_motores for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_delete" on public.age_motores for delete to authenticated using (user_id = auth.uid() and public.life_puede_escribir());

create policy "propio_select" on public.age_uso for select to authenticated using (user_id = auth.uid());

create policy "propio_select" on public.age_rondas for select to authenticated using (user_id = auth.uid());
create policy "propio_insert" on public.age_rondas for insert to authenticated with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_update" on public.age_rondas for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_delete" on public.age_rondas for delete to authenticated using (user_id = auth.uid() and public.life_puede_escribir());

create index if not exists age_uso_dia on public.age_uso (user_id, dia);

-- Guardar o borrar una clave (solo escribir: la app nunca la vuelve a ver).
create or replace function public.age_guardar_clave(p_motor text, p_clave text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.life_puede_escribir() then raise exception 'Sin permiso'; end if;
  if p_motor not in ('groq', 'openrouter') then raise exception 'Motor desconocido'; end if;
  if coalesce(trim(p_clave), '') = '' then
    delete from public.age_claves where user_id = auth.uid() and motor = p_motor;
  else
    insert into public.age_claves (user_id, motor, clave) values (auth.uid(), p_motor, trim(p_clave))
    on conflict (user_id, motor) do update set clave = excluded.clave, updated_at = now();
  end if;
end $$;

-- Qué claves hay cargadas (solo los últimos 4 caracteres, para reconocerla).
create or replace function public.age_claves_estado()
returns table (motor text, termina text, updated_at timestamptz)
language sql security definer set search_path = public as $$
  select motor, right(clave, 4), updated_at from public.age_claves where user_id = auth.uid();
$$;

revoke all on function public.age_guardar_clave(text, text) from public, anon;
revoke all on function public.age_claves_estado() from public, anon;
grant execute on function public.age_guardar_clave(text, text) to authenticated;
grant execute on function public.age_claves_estado() to authenticated;

-- Suma uso de forma atómica (la llama la función con la service role).
create or replace function public.age_sumar_uso(p_user uuid, p_dia date, p_agente text, p_motor text, p_tokens integer)
returns void language sql security definer set search_path = public as $$
  insert into public.age_uso (user_id, dia, agente, motor, pedidos, tokens)
  values (p_user, p_dia, p_agente, p_motor, 1, coalesce(p_tokens, 0))
  on conflict (user_id, dia, agente, motor)
  do update set pedidos = age_uso.pedidos + 1, tokens = age_uso.tokens + coalesce(p_tokens, 0);
$$;
revoke all on function public.age_sumar_uso(uuid, date, text, text, integer) from public, anon, authenticated;

-- ---------- Rondas programadas ----------
-- Cada 15 minutos mira qué rondas tocan (día y hora de Mendoza, una vez por día) y llama a la
-- función con un secreto propio que vive solo en Vault ('agentes_ronda'); la función lo
-- compara con age_secreto_ok() (solo service_role), así no sale nunca de la base.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.age_rondas_que_tocan()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  ahora timestamp := now() at time zone 'America/Argentina/Mendoza';
  secreto text;
  n integer := 0;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'agentes_ronda' limit 1;
  if secreto is null then return 0; end if;
  for r in
    select * from public.age_rondas
    where activa
      and extract(dow from ahora)::int = any (dias)
      and to_char(ahora, 'HH24:MI') >= hora
      and (ultima is null or (ultima at time zone 'America/Argentina/Mendoza')::date < ahora::date)
  loop
    update public.age_rondas set ultima = now() where id = r.id;
    perform net.http_post(
      url := 'https://jxnlgszmywoebjjpacod.supabase.co/functions/v1/agentes-ronda',
      body := jsonb_build_object('accion', 'ronda', 'user_id', r.user_id, 'agentes', to_jsonb(r.agentes), 'programada', true),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ronda-secreto', secreto)
    );
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.age_rondas_que_tocan() from public, anon, authenticated;

select cron.schedule('life-agentes-rondas', '*/15 * * * *', 'select public.age_rondas_que_tocan()');

-- Secreto de las rondas: se crea al azar adentro de la base.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'agentes_ronda') then
    perform vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'agentes_ronda', 'pg_cron -> agentes-ronda');
  end if;
end $$;
create or replace function public.age_secreto_ok(p text)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'agentes_ronda' and decrypted_secret = p);
$$;
revoke all on function public.age_secreto_ok(text) from public, anon, authenticated;
grant execute on function public.age_secreto_ok(text) to service_role;

-- El conector de Claude (life-mcp) no ve las claves ni el uso (además de PRIVADAS en la función).
create or replace function public.life_columnas()
returns table (tabla text, columna text, tipo text, nulable boolean, defecto text)
language sql stable security definer set search_path = public as $$
  select c.table_name::text, c.column_name::text, c.data_type::text, c.is_nullable = 'YES', c.column_default::text
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name in (
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'user_id'
        and table_name not in ('perfiles','api_claves','api_registro','age_claves','age_uso'))
  order by c.table_name, c.ordinal_position;
$$;
revoke all on function public.life_columnas() from public, anon, authenticated;
grant execute on function public.life_columnas() to service_role;
