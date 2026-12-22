begin;
do $$
declare rule text;
declare fn text;
begin
  select pg_get_expr(conbin,conrelid) into strict rule from pg_constraint
  where conrelid = 'public.remodel_funnel_leads'::regclass and conname = 'remodel_biggest_gaps_allowed';
  if position('qualified_v2' in rule) = 0 then
    execute 'alter table public.remodel_funnel_leads drop constraint remodel_biggest_gaps_allowed';
    execute format('alter table public.remodel_funnel_leads add constraint remodel_biggest_gaps_allowed check ((%s) or (%s)) not valid',rule,$rule$
      coalesce(source = 'home_services_funnel' and
        popup_qualification->>'quiz_revision' = 'qualified_v2' and
        project_type in ('remodeling','masonry_hardscaping','roofing','hvac','mechanical_trades') and
        popup_qualification->>'main_trade' = project_type and
        popup_qualification->>'monthly_revenue_band' in ('10k_25k','25k_50k','50k_plus') and
        ((popup_qualification->>'application_stage' = 'contact_captured' and popup_qualification->>'meeting_commitment' is null)
         or (popup_qualification->>'application_stage' = 'complete' and popup_qualification->>'meeting_commitment' = 'yes'
           and popup_qualification->>'project_urgency' in ('ready_now','within_30_days','just_exploring'))),false)
    $rule$);
  end if;
  select pg_get_functiondef('public.update_remodel_funnel_application(uuid,uuid,jsonb)'::regprocedure) into strict fn;
  if position('popup_qualification = case' in fn) = 0 then
    if position('utm_campaign = nullif(p_data->>''utm_campaign'','''')' in fn) = 0 then
      raise exception 'Edit RPC structure changed, cannot safely patch';
    end if;
    fn := replace(fn, 'utm_campaign = nullif(p_data->>''utm_campaign'','''')',
      'utm_campaign = nullif(p_data->>''utm_campaign'',''''), popup_qualification = case when p_data ? ''popup_qualification'' then p_data->''popup_qualification'' else popup_qualification end');
    execute fn;
  end if;
end $$;
commit;