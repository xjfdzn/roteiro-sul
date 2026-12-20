-- Roteiro Sul do Brasil: rode uma vez no SQL Editor do Supabase.
-- As tabelas ficam fechadas. O site só acessa pelas funções, que exigem o código da viagem.
create table if not exists public.viagens (codigo text primary key check (length(codigo) >= 16));
create table if not exists public.roteiro_docs (
  codigo text not null references public.viagens on delete cascade,
  id text not null check (id ~ '^(passeios|config)/[A-Za-z0-9_-]{1,40}$'),
  dados jsonb not null check (pg_column_size(dados) < 20000),
  primary key (codigo, id));
create table if not exists public.roteiro_fotos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null references public.viagens on delete cascade,
  imagem text not null check (length(imagem) < 700000));
alter table public.viagens enable row level security;
alter table public.roteiro_docs enable row level security;
alter table public.roteiro_fotos enable row level security;
revoke all on public.viagens, public.roteiro_docs, public.roteiro_fotos from anon, authenticated;

create or replace function public.roteiro_checar(p_codigo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.viagens v where v.codigo = p_codigo) then
    raise exception 'codigo_invalido';
  end if;
end $$;

create or replace function public.roteiro_ler(p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.roteiro_checar(p_codigo);
  return (select coalesce(jsonb_object_agg(d.id, d.dados), '{}'::jsonb) from public.roteiro_docs d where d.codigo = p_codigo);
end $$;

create or replace function public.roteiro_salvar(p_codigo text, p_id text, p_dados jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.roteiro_checar(p_codigo);
  if p_dados is null or p_dados = 'null'::jsonb then
    delete from public.roteiro_docs d where d.codigo = p_codigo and d.id = p_id;
    return;
  end if;
  if (select count(*) from public.roteiro_docs d where d.codigo = p_codigo and d.id <> p_id) >= 300 then
    raise exception 'limite_passeios';
  end if;
  insert into public.roteiro_docs values (p_codigo, p_id, p_dados)
  on conflict (codigo, id) do update set dados = excluded.dados;
end $$;

create or replace function public.roteiro_foto_salvar(p_codigo text, p_imagem text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare novo uuid;
begin
  perform public.roteiro_checar(p_codigo);
  if p_imagem !~ '^data:image/jpeg;base64,' then raise exception 'imagem_invalida'; end if;
  if (select count(*) from public.roteiro_fotos f where f.codigo = p_codigo) >= 150 then raise exception 'limite_fotos'; end if;
  insert into public.roteiro_fotos (codigo, imagem) values (p_codigo, p_imagem) returning id into novo;
  return novo;
end $$;

create or replace function public.roteiro_foto_ler(p_codigo text, p_foto uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.roteiro_checar(p_codigo);
  return (select f.imagem from public.roteiro_fotos f where f.id = p_foto and f.codigo = p_codigo);
end $$;

revoke execute on function public.roteiro_checar(text) from public, anon, authenticated;
revoke execute on function public.roteiro_ler(text), public.roteiro_salvar(text, text, jsonb),
  public.roteiro_foto_salvar(text, text), public.roteiro_foto_ler(text, uuid) from public;
grant execute on function public.roteiro_ler(text), public.roteiro_salvar(text, text, jsonb),
  public.roteiro_foto_salvar(text, text), public.roteiro_foto_ler(text, uuid) to anon, authenticated;
