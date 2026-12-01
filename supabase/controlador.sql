-- El Controlador (2026-12-01): una vez por día, a las 7:30 de Mendoza, revisa que lo pendiente venga
-- al día (Tablero contra los PR publicados y la nube, plata cargada, actividades que no se pisen).
-- Lo hace la función agentes-ronda (accion 'controlar', archivo controlador.ts) con reglas ($0) y como
-- mucho 1 pedido por día a un motor gratis. Usa el mismo secreto de Vault que las rondas ('agentes_ronda').
-- Aplicar después de agentes-motores.sql. Se puede correr más de una vez.

create or replace function public.age_controlador_diario()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  secreto text;
  n integer := 0;
begin
  select decrypted_secret into secreto from vault.decrypted_secrets where name = 'agentes_ronda' limit 1;
  if secreto is null then return 0; end if;
  -- Solo cuentas activas que usan el Tablero o la plata (algo cargado en los últimos 30 días).
  for r in
    select p.user_id from public.perfiles p
    where p.activo and p.rol <> 'lector'
      and (exists (select 1 from public.dia_tareas t where t.user_id = p.user_id and t.created_at > now() - interval '30 days')
        or exists (select 1 from public.eco_movimientos m where m.user_id = p.user_id and m.created_at > now() - interval '30 days'))
  loop
    perform net.http_post(
      url := 'https://jxnlgszmywoebjjpacod.supabase.co/functions/v1/agentes-ronda',
      body := jsonb_build_object('accion', 'controlar', 'user_id', r.user_id, 'programada', true),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ronda-secreto', secreto),
      timeout_milliseconds := 60000
    );
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.age_controlador_diario() from public, anon, authenticated;

-- 10:30 UTC = 7:30 de Mendoza, antes de la ronda del equipo (así Timón ya ve el Tablero limpio).
select cron.schedule('life-controlador', '30 10 * * *', 'select public.age_controlador_diario()');
