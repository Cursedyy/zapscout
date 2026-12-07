-- PREPARADA, NAO APLICADA. Requires verified shared-database backup and review.
-- No workbook values, no default financial targets, no migration journal entry.
begin;

create table public.mimo_televendas_meses (
 empresa_id uuid not null references public.empresas(id),
 competencia date not null check (extract(day from competencia)=1),
 versao integer not null check (versao>0),
 estado text not null check (estado in ('rascunho','validado')),
 documento jsonb not null, metas jsonb not null,
 fonte text not null check (length(btrim(fonte)) between 3 and 500),
 motivo text not null default '',
 responsavel_financeiro text, comprovacao text, validado_por uuid, validado_em timestamptz,
 operacional jsonb,
 autor_id uuid not null, atualizado_em timestamptz not null default now(),
 primary key (empresa_id,competencia),
 check ((estado='rascunho' and responsavel_financeiro is null and comprovacao is null and validado_por is null and validado_em is null and operacional is null)
 or (estado='validado' and length(btrim(responsavel_financeiro)) between 3 and 200 and length(btrim(comprovacao)) between 5 and 1000 and validado_por is not null and validado_em is not null and jsonb_typeof(operacional)='array'))
);
create table public.mimo_televendas_historico (
 empresa_id uuid not null references public.empresas(id), competencia date not null,
 versao integer not null, registro jsonb not null, autor_id uuid not null,
 criado_em timestamptz not null default now(), primary key(empresa_id,competencia,versao)
);
alter table public.mimo_televendas_meses enable row level security;
alter table public.mimo_televendas_historico enable row level security;
create policy gestao_ler on public.mimo_televendas_meses for select to authenticated using (
 public.tem_papel_empresa(empresa_id,auth.uid(),array['administrador','gestor']::public.empresa_papel[]) and exists(select 1 from public.empresas e where e.id=empresa_id and e.slug='mimo' and e.ativa)
);
create policy gestao_ler on public.mimo_televendas_historico for select to authenticated using (
 public.tem_papel_empresa(empresa_id,auth.uid(),array['administrador','gestor']::public.empresa_papel[]) and exists(select 1 from public.empresas e where e.id=empresa_id and e.slug='mimo' and e.ativa)
);

-- Shape and completeness guard independent of the browser/server validator.
create function public.mimo_televendas_verificar(_d jsonb,_m jsonb,_competencia date,_completo boolean)
returns void language plpgsql set search_path=public,pg_temp as $$
declare
 lado text; campo text; k text; v jsonb; l jsonb; grupo text;
 entradas text[]:=array['receitaBruta','descontos','devolucoes','cmv','taxasCartao','fretes','comissoes','bonificacoes','inadimplencia','outrasVariaveis','brindes','captacaoLeads','salarios','consultorias','sistemas','rateios','outrasFixas','antecipacao','depreciacao','receitasFinanceiras'];
 tributos text[]:=array['icms','pis','cofins','stDifalFcp','ipiOutros','cbsIbs','irpj','adicionalIrpj','csll'];
 dt date; ultimo date:=(_competencia+interval '1 month - 1 day')::date;
begin
 if jsonb_typeof(_d) is distinct from 'object' or _d->'modelo' is distinct from '1'::jsonb or _d->>'competencia' is distinct from _competencia::text or
 exists(select 1 from jsonb_object_keys(_d) x where x not in ('modelo','competencia','orcado','realizado')) then raise exception 'Documento invalido'; end if;
 foreach lado in array array['orcado','realizado'] loop
  l:=_d->lado;
  if jsonb_typeof(l) is distinct from 'object' then raise exception 'Lado invalido'; end if;
  if exists(select 1 from jsonb_object_keys(l) x where x not in ('valores','clientes','metasPercentuais','margemAntesDeducoes','tributos')) then raise exception 'Campo desconhecido'; end if;
  foreach grupo in array array['valores','metasPercentuais','tributos'] loop
   if jsonb_typeof(l->grupo) is distinct from 'object' then raise exception 'Grupo invalido'; end if;
   for k,v in select * from jsonb_each(l->grupo) loop
    if grupo='tributos' then
     if not k=any(tributos) or jsonb_typeof(v) is distinct from 'object' then raise exception 'Tributo invalido'; end if;
     if exists(select 1 from jsonb_object_keys(v) x where x not in ('taxa','apurado')) or not v ?& array['taxa','apurado'] then raise exception 'Tributo incompleto'; end if;
     foreach campo in array array['taxa','apurado'] loop
      if v->campo <> 'null'::jsonb and (jsonb_typeof(v->campo)<>'string' or (v->>campo) !~ (case when campo='apurado' then '^[0-9]{1,12}(\.[0-9]{1,2})?$' else '^[0-9]{1,12}(\.[0-9]{1,12})?$' end)) then raise exception 'Valor tributario invalido'; end if;
     end loop;
    else
     if not k=any(entradas) or (v<>'null'::jsonb and (jsonb_typeof(v)<>'string' or (v#>>'{}') !~ (case when grupo='valores' then '^[0-9]{1,12}(\.[0-9]{1,2})?$' else '^[0-9]{1,12}(\.[0-9]{1,12})?$' end))) then raise exception 'Valor invalido'; end if;
    end if;
   end loop;
  end loop;
  if not l ?& array['clientes','margemAntesDeducoes'] then raise exception 'Campos ausentes'; end if;
  if l->'clientes'<>'null'::jsonb and (jsonb_typeof(l->'clientes')<>'number' or l->>'clientes' !~ '^[0-9]+$' or (l->>'clientes')::numeric>1000000000) then raise exception 'Clientes invalidos'; end if;
  if l->'margemAntesDeducoes'<>'null'::jsonb then
   if jsonb_typeof(l->'margemAntesDeducoes')<>'string' or l->>'margemAntesDeducoes' !~ '^[0-9]{1,12}(\.[0-9]{1,12})?$' then raise exception 'Margem invalida'; end if;
   if (l->>'margemAntesDeducoes')::numeric>1 then raise exception 'Margem invalida'; end if;
  end if;
  if _completo then
   if l#>>'{valores,receitaBruta}' is null or l->>'clientes' is null then raise exception 'DRE incompleta'; end if;
   foreach k in array tributos loop
    if l#>>array['tributos',k,'taxa'] is null and l#>>array['tributos',k,'apurado'] is null then raise exception 'Tributo pendente'; end if;
   end loop;
   foreach k in array entradas loop
    if lado='realizado' and l#>>array['valores',k] is null then raise exception 'Realizado incompleto'; end if;
    if lado='orcado' and k not in ('receitaBruta','cmv') and l#>>array['metasPercentuais',k] is null then raise exception 'Meta pendente'; end if;
   end loop;
   if lado='orcado' and l->>'margemAntesDeducoes' is null then raise exception 'Margem pendente'; end if;
  end if;
 end loop;
 if jsonb_typeof(_m) is distinct from 'object' then raise exception 'Metas invalidas'; end if;
 for k,v in select * from jsonb_each(_m) loop
  if k !~ '^(mes|semana|dia):[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Periodo invalido'; end if;
  dt:=split_part(k,':',2)::date;
  if (k like 'mes:%' and dt<>_competencia) or (k like 'dia:%' and dt not between _competencia and ultimo) or
   (k like 'semana:%' and (extract(isodow from dt)<>1 or dt>ultimo or dt+6<_competencia)) then raise exception 'Periodo fora do mes'; end if;
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'Meta invalida'; end if;
  if not v ?& array['faturamento','clientes','capturados','qualificados','convertidos'] or
   exists(select 1 from jsonb_object_keys(v) x where x not in ('faturamento','clientes','capturados','qualificados','convertidos')) then raise exception 'Meta incompleta'; end if;
  for campo,l in select * from jsonb_each(v) loop
   if l='null'::jsonb then continue; end if;
   if campo='faturamento' then
    if jsonb_typeof(l)<>'string' or l#>>'{}' !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'Meta financeira invalida'; end if;
   elsif jsonb_typeof(l)<>'number' or l#>>'{}' !~ '^[0-9]+$' or (l#>>'{}')::numeric>1000000000 then raise exception 'Meta quantidade invalida'; end if;
  end loop;
 end loop;
end $$;

create function public.mimo_televendas_gravar(_empresa uuid,_ator uuid,_competencia date,_versao integer,_acao text,_dados jsonb)
returns public.mimo_televendas_meses language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.mimo_televendas_meses; papel text;
begin
 -- Membership and company locks make privilege revocation serialize with this write.
 perform 1 from public.empresas where id=_empresa and slug='mimo' and ativa for share;
 if not found then raise exception 'Acesso negado' using errcode='42501'; end if;
 select m.papel into papel from public.empresa_membros m where m.empresa_id=_empresa and m.user_id=_ator and m.ativo for share;
 if papel is null or papel not in ('administrador','gestor') then raise exception 'Acesso negado' using errcode='42501'; end if;
 if _competencia is null or extract(day from _competencia)<>1 or extract(year from _competencia) not between 1900 and 2199 or _versao is null or _versao<0 or jsonb_typeof(_dados) is distinct from 'object' then raise exception 'Entrada invalida'; end if;
 perform pg_advisory_xact_lock(hashtextextended(_empresa::text||':'||_competencia::text,0));
 select * into r from public.mimo_televendas_meses where empresa_id=_empresa and competencia=_competencia for update;
 if coalesce(r.versao,0)<>_versao then raise exception 'Versao desatualizada' using errcode='40001'; end if;
 if _acao='salvar' then
  if length(btrim(coalesce(_dados->>'fonte',''))) not between 3 and 500 or length(coalesce(_dados->>'motivo',''))>500 then raise exception 'Fonte ou motivo invalido'; end if;
  if r.estado='validado' and length(btrim(coalesce(_dados->>'motivo','')))<5 then raise exception 'Informe o motivo da revisao'; end if;
  perform public.mimo_televendas_verificar(_dados->'documento',_dados->'metas',_competencia,false);
  insert into public.mimo_televendas_meses(empresa_id,competencia,versao,estado,documento,metas,fonte,motivo,autor_id)
   values(_empresa,_competencia,_versao+1,'rascunho',_dados->'documento',_dados->'metas',btrim(_dados->>'fonte'),coalesce(_dados->>'motivo',''),_ator)
   on conflict(empresa_id,competencia) do update set versao=excluded.versao,estado='rascunho',documento=excluded.documento,metas=excluded.metas,fonte=excluded.fonte,motivo=excluded.motivo,autor_id=_ator,atualizado_em=now(),responsavel_financeiro=null,comprovacao=null,validado_por=null,validado_em=null,operacional=null
   returning * into r;
 elsif _acao='validar' then
  if r.versao is null or r.estado<>'rascunho' then raise exception 'Salve um rascunho antes de validar'; end if;
  if _competencia>date_trunc('month',now() at time zone 'America/Sao_Paulo')::date then raise exception 'Competencia futura'; end if;
  perform public.mimo_televendas_verificar(r.documento,r.metas,_competencia,true);
  if length(btrim(coalesce(_dados->>'responsavelFinanceiro',''))) not between 3 and 200 or length(btrim(coalesce(_dados->>'comprovacao',''))) not between 5 and 1000 or jsonb_typeof(_dados->'operacional') is distinct from 'array' or jsonb_array_length(_dados->'operacional') not between 33 and 38 then raise exception 'Comprovacao ou indicadores ausentes'; end if;
  update public.mimo_televendas_meses set versao=_versao+1,estado='validado',responsavel_financeiro=btrim(_dados->>'responsavelFinanceiro'),comprovacao=btrim(_dados->>'comprovacao'),validado_por=_ator,validado_em=now(),operacional=_dados->'operacional',autor_id=_ator,atualizado_em=now() where empresa_id=_empresa and competencia=_competencia returning * into r;
 else raise exception 'Acao invalida'; end if;
 insert into public.mimo_televendas_historico(empresa_id,competencia,versao,registro,autor_id) values(_empresa,_competencia,r.versao,to_jsonb(r),_ator);
 return r;
end $$;
-- Rebuild ACLs on ONLY these four new objects. Cloud defaults may grant extra roles
-- (including BYPASSRLS sandbox_exec) access; revoking a fixed list misses groups too.
-- Never change roles, memberships, global default privileges, or unrelated objects.
do $acl$
declare obj record; destinatario record; papel record; tecnico oid;
begin
 for obj in
  select c.oid, c.relowner as dono, c.oid::regclass::text as nome,
   coalesce(c.relacl,acldefault('r',c.relowner)) as acl
  from pg_class c where c.oid in ('public.mimo_televendas_meses'::regclass,'public.mimo_televendas_historico'::regclass)
 loop
  execute format('revoke all privileges on table %s from public',obj.nome);
  for destinatario in select distinct r.rolname from aclexplode(obj.acl) a
   join pg_roles r on r.oid=a.grantee where a.grantee<>obj.dono
  loop
   execute format('revoke all privileges on table %s from %I',obj.nome,destinatario.rolname);
  end loop;
 end loop;
 for obj in
  select p.oid, p.proowner as dono, p.oid::regprocedure::text as nome,
   coalesce(p.proacl,acldefault('f',p.proowner)) as acl
  from pg_proc p where p.oid in (
   'public.mimo_televendas_verificar(jsonb,jsonb,date,boolean)'::regprocedure,
   'public.mimo_televendas_gravar(uuid,uuid,date,integer,text,jsonb)'::regprocedure)
 loop
  execute format('revoke all privileges on function %s from public',obj.nome);
  for destinatario in select distinct r.rolname from aclexplode(obj.acl) a
   join pg_roles r on r.oid=a.grantee where a.grantee<>obj.dono
  loop
   execute format('revoke all privileges on function %s from %I',obj.nome,destinatario.rolname);
  end loop;
 end loop;
 grant select on public.mimo_televendas_meses,public.mimo_televendas_historico to authenticated,service_role;
 grant execute on function public.mimo_televendas_gravar(uuid,uuid,date,integer,text,jsonb) to service_role;

 -- Effective checks include inherited privileges, not only the nominal ACL entries.
 for papel in select oid,rolname from pg_roles where rolname in ('anon','authenticated','service_role') loop
  for obj in select oid from pg_class where oid in ('public.mimo_televendas_meses'::regclass,'public.mimo_televendas_historico'::regclass) loop
   if has_table_privilege(papel.oid,obj.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_table_privilege(papel.oid,obj.oid,'SELECT') is distinct from (papel.rolname<>'anon') then
    raise exception 'ACL DRE incompativel para %: confira herancas antes da aplicacao',papel.rolname;
   end if;
  end loop;
  if has_function_privilege(papel.oid,'public.mimo_televendas_verificar(jsonb,jsonb,date,boolean)','EXECUTE')
   or has_function_privilege(papel.oid,'public.mimo_televendas_gravar(uuid,uuid,date,integer,text,jsonb)','EXECUTE') is distinct from (papel.rolname='service_role') then
   raise exception 'ACL de funcoes DRE incompativel para %',papel.rolname;
  end if;
 end loop;

 select oid into tecnico from pg_roles where rolname='sandbox_exec';
 if tecnico is not null then
  -- MEMBER also covers NOINHERIT memberships usable through SET ROLE. Conservatively
  -- refuse privileged membership instead of silently changing the platform role graph.
  for papel in select oid,rolname from pg_roles where oid=tecnico or pg_has_role(tecnico,oid,'MEMBER') loop
   for obj in select oid from pg_class where oid in ('public.mimo_televendas_meses'::regclass,'public.mimo_televendas_historico'::regclass) loop
    if has_table_privilege(papel.oid,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
     raise exception 'sandbox_exec alcanca privilegios DRE via %; revisar heranca sem alterar papeis globais',papel.rolname;
    end if;
   end loop;
   if has_function_privilege(papel.oid,'public.mimo_televendas_verificar(jsonb,jsonb,date,boolean)','EXECUTE')
    or has_function_privilege(papel.oid,'public.mimo_televendas_gravar(uuid,uuid,date,integer,text,jsonb)','EXECUTE') then
    raise exception 'sandbox_exec alcanca funcoes DRE via %; revisar heranca',papel.rolname;
   end if;
  end loop;
 end if;
end $acl$;
commit;
