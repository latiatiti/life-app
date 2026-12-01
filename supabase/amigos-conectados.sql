-- Amigos conectados (2026-12-01, boceto diseno/amigos-conectados-boceto.html).
-- Dos cuentas de LIFE se conectan; lo que una anota con la otra en su libreta de Amigos (eco_compartidos)
-- aparece solo en la libreta de la otra, con el signo dado vuelta y marcado "cargado por …" (estado 'nuevo').
-- La otra puede decir Va (ok), Corregir (corregido) o No es así (rechazado), y el cambio vuelve a quien lo cargó.
-- Lo anotado antes de conectarse no se toca. Se puede correr más de una vez.

-- 0. La libreta (ya existe en la nube; queda escrita acá para el repo).
create table if not exists public.eco_compartidos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fecha         date not null default current_date,
  persona       text not null default 'Ulises',
  tipo          text not null default 'gasto',
  descripcion   text not null default '',
  total         numeric not null,
  pago          text not null default 'yo',
  parte         numeric not null default 50,
  monto         numeric not null,
  movimiento_id uuid,
  compra_id     uuid,
  created_at    timestamptz not null default now()
);
alter table public.eco_compartidos enable row level security;

-- 1. Columnas nuevas: quién lo cargó (si no fuiste vos), el renglón gemelo, en qué quedó y el porqué.
alter table public.eco_compartidos add column if not exists origen    uuid;
alter table public.eco_compartidos add column if not exists espejo_de uuid;
alter table public.eco_compartidos add column if not exists estado    text not null default 'ok';
alter table public.eco_compartidos add column if not exists nota      text;
do $$ begin
  alter table public.eco_compartidos add constraint eco_compartidos_estado_chk
    check (estado in ('ok','nuevo','corregido','rechazado','anulado'));
exception when duplicate_object then null; end $$;
create index if not exists eco_compartidos_espejo on public.eco_compartidos (espejo_de);

-- 2. Vínculos: quién invitó a quién y cómo se llaman en cada libreta.
create table if not exists public.ami_vinculos (
  id            uuid primary key default gen_random_uuid(),
  de            uuid not null references auth.users(id) on delete cascade,  -- quien invita
  para          uuid not null references auth.users(id) on delete cascade,  -- quien recibe
  nombre_de     text not null,          -- cómo llama "de" al otro en su libreta (= eco_compartidos.persona)
  nombre_para   text,                   -- cómo llama "para" a quien invitó (se elige al aceptar)
  quien_invita  text not null,          -- nombre visible de quien invita, para la tarjeta "quiere conectar"
  estado        text not null default 'pendiente' check (estado in ('pendiente','aceptado','cortado')),
  desde         timestamptz,
  created_at    timestamptz not null default now(),
  unique (de, para)
);
alter table public.ami_vinculos enable row level security;
-- Cada uno ve solo sus vínculos. Se escriben solo con las funciones de abajo.
drop policy if exists "ami_ver" on public.ami_vinculos;
create policy "ami_ver" on public.ami_vinculos for select to authenticated using (auth.uid() in (de, para));

-- 3. Funciones de la app.
create or replace function public.ami_invitar(p_usuario text, p_nombre text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_para uuid; v_id uuid; v_quien text;
begin
  if auth.uid() is null or not public.life_puede_escribir() then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_nombre), '') = '' then raise exception 'Falta el nombre'; end if;
  select user_id into v_para from public.perfiles where lower(usuario) = lower(trim(p_usuario)) and activo;
  if v_para is null then raise exception 'No hay ninguna cuenta de LIFE con ese usuario'; end if;
  if v_para = auth.uid() then raise exception 'Ese sos vos'; end if;
  if (select count(*) from public.ami_vinculos where de = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Llegaste al tope de 10 invitaciones por día';
  end if;
  if exists (select 1 from public.ami_vinculos where de = v_para and para = auth.uid() and estado <> 'cortado') then
    raise exception 'Esa persona ya te invitó: aceptala desde Amigos';
  end if;
  select coalesce(nullif(trim(nombre), ''), usuario) into v_quien from public.perfiles where user_id = auth.uid();
  insert into public.ami_vinculos (de, para, nombre_de, quien_invita)
  values (auth.uid(), v_para, trim(p_nombre), coalesce(v_quien, 'Alguien'))
  on conflict (de, para) do update set estado = 'pendiente', nombre_de = excluded.nombre_de, nombre_para = null, desde = null
    where ami_vinculos.estado = 'cortado'
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.ami_responder(p_id uuid, p_acepta boolean, p_nombre text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.life_puede_escribir() then raise exception 'Sin permiso'; end if;
  if p_acepta then
    if coalesce(trim(p_nombre), '') = '' then raise exception 'Falta el nombre'; end if;
    update public.ami_vinculos set estado = 'aceptado', nombre_para = trim(p_nombre), desde = now()
     where id = p_id and para = auth.uid() and estado = 'pendiente';
  else
    update public.ami_vinculos set estado = 'cortado'
     where id = p_id and para = auth.uid() and estado = 'pendiente';
  end if;
end $$;

create or replace function public.ami_cortar(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.life_puede_escribir() then raise exception 'Sin permiso'; end if;
  update public.ami_vinculos set estado = 'cortado' where id = p_id and auth.uid() in (de, para);
end $$;

revoke all on function public.ami_invitar(text, text), public.ami_responder(uuid, boolean, text), public.ami_cortar(uuid) from public, anon;
grant execute on function public.ami_invitar(text, text), public.ami_responder(uuid, boolean, text), public.ami_cortar(uuid) to authenticated;

-- 4. Antes de guardar: desde la app nadie puede inventar el origen ni el gemelo.
create or replace function public.ami_proteger() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;  -- lo escribe la copia automática
  if tg_op = 'INSERT' then
    new.origen := null; new.espejo_de := null; new.estado := 'ok';
  else
    new.origen := old.origen; new.espejo_de := old.espejo_de;
    if old.origen is null and new.estado in ('nuevo','corregido','rechazado') and new.estado <> old.estado then
      new.estado := old.estado;  -- esos estados los pone solo el otro
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ami_proteger on public.eco_compartidos;
create trigger ami_proteger before insert or update on public.eco_compartidos
  for each row execute function public.ami_proteger();

-- 5. Después de guardar: la copia al amigo y las respuestas de vuelta.
create or replace function public.ami_espejo() returns trigger language plpgsql security definer set search_path = public as $$
declare v_amigo uuid; v_nombre text; v_id uuid; v_quien text;
begin
  if pg_trigger_depth() > 1 then return null; end if;

  if tg_op = 'INSERT' then
    select case when v.de = new.user_id then v.para else v.de end,
           case when v.de = new.user_id then v.nombre_para else v.nombre_de end
      into v_amigo, v_nombre
      from public.ami_vinculos v
     where v.estado = 'aceptado'
       and ((v.de = new.user_id and lower(v.nombre_de) = lower(trim(new.persona)))
         or (v.para = new.user_id and lower(v.nombre_para) = lower(trim(new.persona))))
     limit 1;
    if v_amigo is null then return null; end if;
    insert into public.eco_compartidos (user_id, fecha, persona, tipo, descripcion, total, pago, parte, monto, origen, espejo_de, estado)
    values (v_amigo, new.fecha, v_nombre, new.tipo, new.descripcion, new.total,
            case when new.pago = 'yo' then 'otro' else 'yo' end,
            case when new.tipo = 'gasto' then 100 - new.parte else new.parte end,
            -new.monto, new.user_id, new.id, 'nuevo')
    returning id into v_id;
    update public.eco_compartidos set espejo_de = v_id where id = new.id;
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if new.espejo_de is null then return null; end if;
    if new.origen is null then
      -- Quien lo cargó lo cambió: el gemelo se actualiza y vuelve a "para revisar".
      if (new.monto, new.total, new.fecha, new.descripcion, new.parte, new.tipo)
         is distinct from (old.monto, old.total, old.fecha, old.descripcion, old.parte, old.tipo) then
        update public.eco_compartidos
           set monto = -new.monto, total = new.total, fecha = new.fecha, descripcion = new.descripcion, tipo = new.tipo,
               parte = case when new.tipo = 'gasto' then 100 - new.parte else new.parte end,
               estado = 'nuevo', nota = null
         where id = new.espejo_de and origen = new.user_id;
      end if;
    elsif new.estado in ('corregido','rechazado')
          and (new.estado, new.monto, new.nota) is distinct from (old.estado, old.monto, old.nota) then
      -- El otro corrigió o rechazó: vuelve a quien lo cargó (solo si el gemelo de verdad apunta acá).
      update public.eco_compartidos set estado = new.estado, nota = new.nota, monto = -new.monto
       where id = new.espejo_de and user_id = new.origen and espejo_de = new.id;
    elsif old.estado in ('corregido','rechazado') and new.estado in ('nuevo','ok') then
      -- DESHACER de una corrección o un rechazo: quien lo cargó vuelve a tenerlo como estaba.
      update public.eco_compartidos set estado = 'ok', nota = null, monto = -new.monto
       where id = new.espejo_de and user_id = new.origen and espejo_de = new.id;
    end if;
    return null;
  end if;

  -- DELETE (también el DESHACER de una carga)
  if old.espejo_de is null then return null; end if;
  if old.origen is null then
    delete from public.eco_compartidos where id = old.espejo_de and origen = old.user_id and estado = 'nuevo';
    update public.eco_compartidos set estado = 'rechazado', nota = 'Lo borró quien lo cargó', espejo_de = null
     where id = old.espejo_de and origen = old.user_id;
  else
    select coalesce(nullif(trim(nombre), ''), usuario) into v_quien from public.perfiles where user_id = old.user_id;
    update public.eco_compartidos set estado = 'rechazado', nota = coalesce(v_quien, 'Tu amigo') || ' lo sacó de su cuenta', espejo_de = null
     where id = old.espejo_de and user_id = old.origen and espejo_de = old.id;
  end if;
  return null;
end $$;
drop trigger if exists ami_espejo on public.eco_compartidos;
create trigger ami_espejo after insert or update or delete on public.eco_compartidos
  for each row execute function public.ami_espejo();
