begin;
do $$
declare rule text;
begin
  select pg_get_expr(conbin,conrelid) into strict rule from pg_constraint
  where conrelid='public.remodel_funnel_leads'::regclass and conname='remodel_biggest_gaps_allowed';
  if position('investment_ready' in rule) = 0 then
    execute 'alter table public.remodel_funnel_leads drop constraint remodel_biggest_gaps_allowed';
    execute format('alter table public.remodel_funnel_leads add constraint remodel_biggest_gaps_allowed check ((%s) or (%s)) not valid',rule,$rule$
      coalesce(source = 'home_services_funnel' and
        popup_qualification->>'quiz_revision' = 'qualified_v2' and
        project_type in ('remodeling','masonry_hardscaping','roofing','hvac','mechanical_trades') and
        popup_qualification->>'main_trade' = project_type and
        popup_qualification->>'monthly_revenue_band' = 'under_10k' and
        popup_qualification->>'investment_ready' = 'yes' and
        ((popup_qualification->>'application_stage' = 'contact_captured' and popup_qualification->>'meeting_commitment' is null)
          or (popup_qualification->>'application_stage' = 'complete' and popup_qualification->>'meeting_commitment' = 'yes'
            and popup_qualification->>'project_urgency' in ('ready_now','within_30_days','just_exploring'))),false)
    $rule$);
  end if;
end $$;
commit;