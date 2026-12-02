-- Plata en vivo (2026-12-02, pedido de ella; boceto diseno/plata-en-vivo-boceto.html).
-- Cada vez que ella mira cuánto hay de verdad en una caja (MP, efectivo…) queda un cuadre.
-- Lo que "debería haber" = real del último cuadre + lo cargado con fecha posterior (src/modules/economia/plataVivo.ts
-- y la herramienta plata_en_vivo del conector). Aplicar después de cuentas.sql y seguridad.sql.

create table if not exists public.eco_cuadres (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cuenta_id  uuid not null references public.eco_cuentas(id) on delete cascade,
  fecha      date not null,            -- lo real incluye todo lo de esta fecha o antes
  real       numeric(14,2) not null,
  nota       text,
  created_at timestamptz not null default now()
);

alter table public.eco_cuadres enable row level security;

create policy "propio_select" on public.eco_cuadres for select to authenticated using (user_id = auth.uid());
create policy "propio_insert" on public.eco_cuadres for insert to authenticated with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_update" on public.eco_cuadres for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and public.life_puede_escribir());
create policy "propio_delete" on public.eco_cuadres for delete to authenticated using (user_id = auth.uid() and public.life_puede_escribir());

create index if not exists eco_cuadres_user on public.eco_cuadres (user_id, cuenta_id, fecha);
