do $$
declare rule text; updated_rule text;
begin
  select pg_get_expr(conbin,conrelid) into strict rule from pg_constraint
  where conrelid='public.remodel_funnel_leads'::regclass and conname='remodel_biggest_gaps_allowed';
  updated_rule := replace(rule, 'ARRAY[''remodeling''::text, ''masonry_hardscaping''::text, ''roofing''::text, ''hvac''::text, ''mechanical_trades''::text, ''junk_removal''::text]', 'ARRAY[''remodeling''::text, ''masonry_hardscaping''::text, ''roofing''::text, ''hvac''::text, ''mechanical_trades''::text, ''junk_removal''::text, ''other_service''::text]');
  if updated_rule = rule then
    raise exception 'Expected qualified trade allowlists not found';
  end if;
  execute 'alter table public.remodel_funnel_leads drop constraint remodel_biggest_gaps_allowed';
  execute format('alter table public.remodel_funnel_leads add constraint remodel_biggest_gaps_allowed check (%s) not valid',updated_rule);
end $$;
