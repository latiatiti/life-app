-- 2026-11-30: Gemini como tercer motor del equipo (Panel → Motores) y del ayudante de tareas.
-- Se puede correr más de una vez.
alter table public.age_claves drop constraint if exists age_claves_motor_check;
alter table public.age_claves add constraint age_claves_motor_check check (motor in ('groq', 'openrouter', 'gemini'));

create or replace function public.age_guardar_clave(p_motor text, p_clave text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.life_puede_escribir() then raise exception 'Sin permiso'; end if;
  if p_motor not in ('groq', 'openrouter', 'gemini') then raise exception 'Motor desconocido'; end if;
  if coalesce(trim(p_clave), '') = '' then
    delete from public.age_claves where user_id = auth.uid() and motor = p_motor;
  else
    insert into public.age_claves (user_id, motor, clave) values (auth.uid(), p_motor, trim(p_clave))
    on conflict (user_id, motor) do update set clave = excluded.clave, updated_at = now();
  end if;
end $$;
revoke all on function public.age_guardar_clave(text, text) from public, anon;
grant execute on function public.age_guardar_clave(text, text) to authenticated;
