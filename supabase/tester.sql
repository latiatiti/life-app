-- El Tester (2026-12-02): nada de un agente pasa a Hecho sin que él lo pruebe, y vigila las conexiones.
-- Lo hace la función agentes-ronda (accion 'tester', archivo tester.ts) con reglas ($0); como mucho
-- 2 pedidos a un motor gratis por vuelta. Usa el mismo secreto de Vault que las rondas ('agentes_ronda').
-- Aplicar después de agentes-motores.sql y controlador.sql. Se puede correr más de una vez.

-- 1. Tareas de agentes: nuevo estado 'a_probar' + qué probar y qué salió.
alter table public.age_trabajos drop constraint if exists age_trabajos_estado_check;
alter table public.age_trabajos add constraint age_trabajos_estado_check
  check (estado in ('pedido', 'en_curso', 'a_probar', 'espera_ok', 'hecho', 'frenado'));
alter table public.age_trabajos add column if not exists prueba jsonb;       -- {tabla, donde:{col:valor}, minimo, desde} o lista
alter table public.age_trabajos add column if not exists veredicto text;     -- aprobada | no_aprobada | a_medias
alter table public.age_trabajos add column if not exists probado_at timestamptz;

-- 2. Conexiones: una fila por servicio, la escribe solo la función (service role). Nunca guarda claves.
create table if not exists public.age_conexiones (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  servicio    text not null,
  nombre      text not null,
  estado      text not null check (estado in ('ok', 'falla', 'sin_config', 'aviso')),
  detalle     text,
  probado_at  timestamptz not null default now(),
  ultimo_ok   timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, servicio)
);
alter table public.age_conexiones enable row level security;
drop policy if exists "propio_select" on public.age_conexiones;
create policy "propio_select" on public.age_conexiones for select to authenticated using (user_id = auth.uid());

-- La app lista cada tabla ordenada por created_at: age_motores y age_uso no la tenían y por eso
-- Panel → Motores decía "Falta activar los motores" aunque la tabla estaba (no dejaba guardar claves).
alter table public.age_motores add column if not exists created_at timestamptz not null default now();
alter table public.age_uso add column if not exists created_at timestamptz not null default now();
alter table public.age_conexiones add column if not exists created_at timestamptz not null default now();

-- 3. Al pasar una tarea a 'a_probar', el Tester la prueba enseguida (pg_net sale al terminar la transacción).
create or replace function public.age_tester_llamar(p_user uuid, p_que text)
returns void language plpgsql security definer set search_path = public as $$
declare secreto text;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'agentes_ronda' limit 1;
  if secreto is null then return; end if;
  perform net.http_post(
    url := 'https://jxnlgszmywoebjjpacod.supabase.co/functions/v1/agentes-ronda',
    body := jsonb_build_object('accion', 'tester', 'que', p_que, 'user_id', p_user, 'programada', true),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ronda-secreto', secreto),
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function public.age_tester_llamar(uuid, text) from public, anon, authenticated;

create or replace function public.age_tester_al_listo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'a_probar' and (tg_op = 'INSERT' or old.estado is distinct from 'a_probar') then
    perform public.age_tester_llamar(new.user_id, 'entregas');
  end if;
  return new;
end $$;
drop trigger if exists age_tester_al_listo on public.age_trabajos;
create trigger age_tester_al_listo after insert or update of estado on public.age_trabajos
  for each row execute function public.age_tester_al_listo();

-- 4. Cada mañana 7:35 de Mendoza (después del Controlador): conexiones + lo que quedó sin probar.
create or replace function public.age_tester_diario()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select p.user_id from public.perfiles p where p.activo and p.rol = 'superadmin' loop
    perform public.age_tester_llamar(r.user_id, 'todo');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.age_tester_diario() from public, anon, authenticated;
select cron.schedule('life-tester', '35 10 * * *', 'select public.age_tester_diario()');
