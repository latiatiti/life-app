-- Ayudante "Contame qué hiciste" (2026-11-28): solo cuenta cuántas veces se usó por día,
-- para el tope de 30. No guarda lo que se manda. Fuera de TABLAS (no va al respaldo).
create table if not exists public.ayu_uso (
  user_id uuid not null references auth.users(id) on delete cascade,
  fecha date not null,
  n int not null default 0,
  primary key (user_id, fecha)
);
alter table public.ayu_uso enable row level security;
-- Cada cuenta puede ver su propio uso; escribir solo lo hace la función (service_role).
create policy ayu_uso_ver on public.ayu_uso for select using (auth.uid() = user_id);

-- Suma uno y devuelve cuántas van; -1 si ya llegó al tope.
create or replace function public.life_ayudante_usar(p_user uuid, p_fecha date, p_tope int)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into ayu_uso (user_id, fecha, n) values (p_user, p_fecha, 0)
    on conflict (user_id, fecha) do nothing;
  update ayu_uso set n = n + 1 where user_id = p_user and fecha = p_fecha and n < p_tope returning n into v;
  return coalesce(v, -1);
end $$;
revoke all on function public.life_ayudante_usar(uuid, date, int) from public, anon, authenticated;
grant execute on function public.life_ayudante_usar(uuid, date, int) to service_role;
