-- Sodería automática (2026-12-02): la función `soderia` trae sola, cada hora, la ficha de la usuaria
-- en Personal del software de la sodería Tía Titi (sueldo, semanas sin cobrar, lo que le deben) y la
-- copia a sod_cuenta + el ingreso del reparto. Sin Claude en el medio.
-- Va después de supabase/soderia.sql (tablas sod_cuenta y sod_repartos, ya aplicadas en la nube).
-- Se puede correr más de una vez.

alter table public.sod_cuenta add column if not exists ultimo_cierre date;      -- último sábado devengado
alter table public.sod_cuenta add column if not exists pagos_desde   date;      -- pagos desde acá se ofrecen para sumar a la caja
alter table public.sod_cuenta add column if not exists error         text;      -- último error de la copia (null = anduvo)
alter table public.sod_cuenta add column if not exists error_at      timestamptz;

-- Secreto con el que pg_cron llama a la función: se crea al azar adentro de la base.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'soderia_disparo') then
    perform vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'soderia_disparo', 'pg_cron -> soderia');
  end if;
end $$;

create or replace function public.sod_secreto_ok(p text)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'soderia_disparo' and decrypted_secret = p);
$$;
revoke all on function public.sod_secreto_ok(text) from public, anon, authenticated;

create or replace function public.sod_traer()
returns void language plpgsql security definer set search_path = public as $$
declare secreto text;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'soderia_disparo';
  perform net.http_post(
    url := 'https://jxnlgszmywoebjjpacod.supabase.co/functions/v1/soderia',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-soderia-disparo', secreto)
  );
end $$;
revoke all on function public.sod_traer() from public, anon, authenticated;

-- Cada hora, a los 7 minutos.
select cron.schedule('life-soderia', '7 * * * *', 'select public.sod_traer()');
