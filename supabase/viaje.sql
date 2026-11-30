-- Viajes (2026-11-30, pedido de ella; boceto de Sapires diseno/viaje-boceto.html, dirección A "Ficha").
-- Un viaje por fila: destino, fechas, quiénes van, gastos (pasaje, alojamiento…), datos sueltos y lo que falta completar.
-- Las deudas con los amigos NO se guardan acá: salen de eco_compartidos (Amigos), por el nombre de cada uno.
-- Aplicar después de cuentas.sql y seguridad.sql.

create table if not exists public.via_viajes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre     text not null,
  destino    text,
  ida        date,
  vuelta     date,
  amigos     jsonb not null default '[]',   -- ["Gena", "Manu"] = como figuran en Amigos (eco_compartidos.persona)
  gastos     jsonb not null default '[]',   -- [{id, concepto, tipo pasaje|alojamiento|otro, total, mi_parte, pagado, moneda ARS|USD, a_quien, nota, aprox}]
  datos      jsonb not null default '[]',   -- [{id, texto, detalle}] ej. escala, vuelos, dirección
  completar  jsonb not null default '[]',   -- [{id, texto, hecho}] lo que falta saber
  notas      text,
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.via_viajes enable row level security;

create policy "propio_select" on public.via_viajes for select to authenticated using (user_id = auth.uid());
create policy "propio_insert" on public.via_viajes for insert to authenticated with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_update" on public.via_viajes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_delete" on public.via_viajes for delete to authenticated using (user_id = auth.uid() and public.life_puede_escribir());

create index if not exists via_viajes_user on public.via_viajes (user_id, ida);
