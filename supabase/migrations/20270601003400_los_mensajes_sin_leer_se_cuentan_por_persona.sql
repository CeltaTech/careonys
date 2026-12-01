-- Los mensajes sin leer de Comunicación se cuentan para cada persona del Panel.
--
-- Cada persona del Panel guarda, por conversación, hasta qué momento la leyó. Una conversación se
-- marca leída al abrirla en Comunicación. Un mensaje entrante posterior a esa marca cuenta como
-- sin leer para esa persona, y para ninguna otra.
--
-- Qué es un mensaje entrante:
--   * en el canal interno, el que escribió el Asistente, no una persona del Panel;
--   * en WhatsApp, el de dirección entrante.
--
-- Qué conversaciones cuenta cada persona lo decide la protección por fila de los mensajes, porque
-- la función corre con los permisos de quien pregunta: el Coordinador cuenta sólo las de su zona.
--
-- Cada marca es de una persona y de una Prestadora. Nadie ve ni toca la marca de otro.

create table public.conversaciones_leidas (
  id uuid primary key default gen_random_uuid(),
  prestadora_id uuid not null references public.prestadoras(id) on delete cascade,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  canal text not null,
  conversacion_id uuid not null,
  leido_hasta timestamptz not null default now(),
  constraint conversaciones_leidas_canal_conocido check (canal in ('interno', 'whatsapp')),
  constraint conversaciones_leidas_una_por_persona unique (prestadora_id, usuario_id, canal, conversacion_id)
);

create index conversaciones_leidas_de_la_persona
  on public.conversaciones_leidas (prestadora_id, usuario_id);

alter table public.conversaciones_leidas enable row level security;

create policy cada_persona_lee_sus_marcas
  on public.conversaciones_leidas for select to authenticated
  using (prestadora_id = interno.prestadora_actual() and usuario_id = auth.uid());

create policy cada_persona_anota_sus_marcas
  on public.conversaciones_leidas for insert to authenticated
  with check (
    prestadora_id = interno.prestadora_actual()
    and usuario_id = auth.uid()
    and interno.es_personal_de_la_prestadora()
  );

create policy cada_persona_corre_sus_marcas
  on public.conversaciones_leidas for update to authenticated
  using (prestadora_id = interno.prestadora_actual() and usuario_id = auth.uid())
  with check (prestadora_id = interno.prestadora_actual() and usuario_id = auth.uid());

revoke all on public.conversaciones_leidas from public, anon;
grant select, insert, update on public.conversaciones_leidas to authenticated;

-- Marca leída una conversación hasta este momento. Nunca retrocede una marca: si ya estaba leída
-- más adelante, queda como estaba.
create or replace function public.marcar_conversacion_leida(p_canal text, p_conversacion_id uuid)
returns void
language sql
security invoker
set search_path = public, interno
as $$
  insert into public.conversaciones_leidas (prestadora_id, usuario_id, canal, conversacion_id, leido_hasta)
  values (interno.prestadora_actual(), auth.uid(), p_canal, p_conversacion_id, now())
  on conflict (prestadora_id, usuario_id, canal, conversacion_id)
  do update set leido_hasta = greatest(public.conversaciones_leidas.leido_hasta, excluded.leido_hasta);
$$;

-- Los mensajes entrantes sin leer de quien pregunta, por conversación. Sólo las conversaciones con
-- alguno sin leer.
create or replace function public.mensajes_sin_leer()
returns table (canal text, conversacion_id uuid, cantidad integer)
language sql
stable
security invoker
set search_path = public, interno
as $$
  select 'interno'::text, m.asistente_id, count(*)::integer
  from public.mensajes_asistente m
  left join public.conversaciones_leidas l
    on l.prestadora_id = m.prestadora_id
   and l.usuario_id = auth.uid()
   and l.canal = 'interno'
   and l.conversacion_id = m.asistente_id
  where m.prestadora_id = interno.prestadora_actual()
    and m.usuario_id is distinct from auth.uid()
    and (
      m.usuario_id is null
      or m.usuario_id = m.asistente_id
      or exists (
        select 1 from public.asistentes a
        where a.id = m.asistente_id and a.usuario_id = m.usuario_id
      )
    )
    and (l.leido_hasta is null or m.created_at > l.leido_hasta)
  group by m.asistente_id
  union all
  select 'whatsapp'::text, w.conversacion_id, count(*)::integer
  from public.mensajes_whatsapp w
  left join public.conversaciones_leidas l
    on l.prestadora_id = w.prestadora_id
   and l.usuario_id = auth.uid()
   and l.canal = 'whatsapp'
   and l.conversacion_id = w.conversacion_id
  where w.prestadora_id = interno.prestadora_actual()
    and w.direccion = 'entrante'
    and (l.leido_hasta is null or w.created_at > l.leido_hasta)
  group by w.conversacion_id;
$$;

revoke all on function public.marcar_conversacion_leida(text, uuid) from public, anon;
revoke all on function public.mensajes_sin_leer() from public, anon;
grant execute on function public.marcar_conversacion_leida(text, uuid) to authenticated;
grant execute on function public.mensajes_sin_leer() to authenticated;

notify pgrst, 'reload schema';
