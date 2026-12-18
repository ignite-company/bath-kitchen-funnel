begin;
alter table public.remodel_funnel_leads add column if not exists popup_qualification jsonb;
do $$
declare rule text;
begin
  select pg_get_expr(conbin,conrelid) into strict rule from pg_constraint
  where conrelid = 'public.remodel_funnel_leads'::regclass and conname = 'remodel_biggest_gaps_allowed';
  execute 'alter table public.remodel_funnel_leads drop constraint remodel_biggest_gaps_allowed';
  execute format('alter table public.remodel_funnel_leads add constraint remodel_biggest_gaps_allowed check ((%s) or (%s)) not valid',rule,$rule$
    coalesce(source = 'home_services_funnel' and project_type = 'remodeling'
      and jsonb_typeof(popup_qualification) = 'object'
      and popup_qualification->>'available_for_estimates' in ('yes','no')
      and popup_qualification->>'monthly_revenue_band' in ('under_10k','10k_20k','30k_50k','50k_plus')
      and popup_qualification->>'meeting_commitment' = 'yes',false)
  $rule$);
end;
$$;
commit;
