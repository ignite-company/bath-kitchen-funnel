ALTER TABLE public.remodel_funnel_leads
  DROP CONSTRAINT remodel_biggest_gaps_allowed,
  ADD CONSTRAINT remodel_biggest_gaps_allowed CHECK ((((cardinality(biggest_gaps) >= 1) OR ((monthly_bathroom_remodels IS NOT NULL) AND COALESCE((capacity = ANY (ARRAY['yes'::text, 'limited'::text, 'booked_out'::text])), false)) OR COALESCE((capacity = ANY (ARRAY['0'::text, '1_2'::text, '3_5'::text, '6_10'::text, '10_plus'::text])), false) OR ((source = 'home_services_funnel'::text) AND (service_area IS NOT NULL) AND COALESCE(((project_type = ANY (ARRAY['construction_roofing'::text, 'mechanical_trades'::text, 'outdoor_services'::text, 'flooring_coatings'::text, 'junk_cleaning'::text, 'other_service'::text])) AND (monthly_revenue = ANY (ARRAY['under_15k'::text, '15k_30k'::text, '30k_75k'::text, '75k_plus'::text])) AND (capacity = ANY (ARRAY['yes'::text, 'limited'::text, 'booked_out'::text]))), false)) OR COALESCE((
  source = 'home_services_funnel'
  AND project_type = 'remodeling'
  AND service_area ~ '^[0-9]{5}$'
  AND monthly_revenue IN ('under_20k','20k_50k','50k_100k','100k_plus')
  AND biggest_gap IS NULL AND capacity IS NULL
  AND readiness IS NULL AND monthly_inquiries IS NULL
  AND monthly_bathroom_remodels IS NULL
), false)) AND (biggest_gaps <@ ARRAY['missed_calls'::text, 'slow_followup'::text, 'reactivation'::text, 'reviews'::text, 'lead_quality'::text, 'other'::text, 'not_enough_leads'::text, 'low_conversion'::text, 'poor_follow_up'::text, 'repeat_business'::text, 'inconsistent_growth'::text, 'online_presence'::text, 'operations'::text]))) NOT VALID;
