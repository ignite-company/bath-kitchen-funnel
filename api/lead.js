'use strict';
const { randomUUID } = require('node:crypto');

// Server-side qualification intake. No Meta Pixel or analytics SDK.
// Save consented applications to Supabase, then notify GoHighLevel.

const allowed = {
  project_type: ['kitchens','bathrooms','both','remodeling','hvac','plumbing','electrical','roofing','landscaping','junk_removal','restoration','cleaning','pest_control','garage_doors','other_home_service','roofing_siding','masonry_hardscaping','interior_remodeling','tree_service','painting','auto_detailing','pressure_washing','other_service','epoxy_coatings','flooring','construction_roofing','mechanical_trades','outdoor_services','flooring_coatings','junk_cleaning'],
  monthly_revenue: ['under_20k','20k_50k','50k_100k','100k_plus','5k_10k','10k_30k','30k_60k','60k_100k','15k_30k'],
  monthly_inquiries: ['under_10','10_25','26_50','50_plus','unsure'],
  biggest_gap: ['missed_calls','slow_followup','reactivation','reviews','lead_quality','other','not_enough_leads','low_conversion','poor_follow_up','repeat_business','inconsistent_growth','relying_on_referrals','online_presence','operations'],
  capacity: ['yes','limited','booked_out','unsure','0','1_2','3_5','6_10','10_plus'],
  readiness: ['ready_now','need_details','not_ready','within_30_days','one_to_three_months','just_exploring']
};

const bathroomAnswers = {
  remodels: {'0_1':'0–1','2_4':'2–4','5_8':'5–8','8_plus':'8+'},
  challenge: {not_enough_leads:'Not enough leads',lead_quality:'Poor-quality leads',inconsistent_growth:'Inconsistent workflow',relying_on_referrals:'Relying too much on referrals'},
  projectValue: {under_10k:'Under $10,000','10k_20k':'$10,000–$20,000','20k_35k':'$20,000–$35,000','35k_plus':'$35,000+'},
  revenue: {under_15k:'Under $15k','15k_30k':'$15k–$30k','30k_75k':'$30k–$75k','75k_plus':'$75k+'},
  capacity: {yes:'Yes, ready now',maybe:'Maybe, need details',not_now:'Not right now'},
  capacityStorage: {yes:'yes',maybe:'limited',not_now:'booked_out'},
  readiness: {ready_now:'Immediately',within_30_days:'Within 30 days',one_to_three_months:'Within 60–90 days',just_exploring:'Just exploring options'}
};
const isChoice = (choices,value) => typeof value==='string' && Object.hasOwn(choices,value);

function limited(value, max) {
  return typeof value === 'string' ? value.trim().slice(0,max) : '';
}
function validText(value, max, min=1) {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

function normalizeEngagement(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.version !== 1) return null;
  const bounded = (value, max) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0;
  const locations = new Set(['hero','bottom']);
  const testimonials = ['ryan','jeremy','jeffrey'];
  return {
    version:1,
    vsl_impression:input.vsl_impression === true,
    vsl_clicked:input.vsl_clicked === true,
    muted_watch_seconds:bounded(input.muted_watch_seconds,14400),
    sound_watch_seconds:bounded(input.sound_watch_seconds,14400),
    vsl_duration_seconds:bounded(input.vsl_duration_seconds,14400),
    sound_watch_percent:bounded(input.sound_watch_percent,100),
    vsl_ended:input.vsl_ended === true,
    cta_click_count:bounded(input.cta_click_count,100),
    first_cta_location:locations.has(input.first_cta_location)?input.first_cta_location:null,
    last_cta_location:locations.has(input.last_cta_location)?input.last_cta_location:null,
    testimonials_clicked:Array.isArray(input.testimonials_clicked)?testimonials.filter(name=>input.testimonials_clicked.includes(name)):[]
  };
}

function send(res,status,result) {
  res.status(status).setHeader('Cache-Control','no-store');
  return res.json(result);
}

module.exports = async function handler(req,res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method !== 'POST') {
    res.setHeader('Allow','POST');
    return send(res,405,{error:'Method not allowed'});
  }
  if(!String(req.headers['content-type']||'').includes('application/json')) return send(res,415,{error:'Use JSON'});
  const length = Number(req.headers['content-length'] || 0);
  if(length > 12000) return send(res,413,{error:'Request is too large'});
  let data = req.body;
  if(typeof data === 'string') {
    try {data = JSON.parse(data);}catch {return send(res,400,{error:'Invalid request'});}
  }
  if(!data || typeof data !== 'object' || Array.isArray(data)) return send(res,400,{error:'Invalid request'});
  // Honeypot. Never create records for bots filling hidden fields.
  if(data.other_field) return send(res,201,{ok:true});
  // Keep earlier quiz versions working while supporting capacity-based qualification.
  const isPopupFlow = data.funnel_version === 'ignite_popup_dec18';
  const isMeetingPopup = isPopupFlow && data.quiz_revision === 'qualified_v4';
  const isSimplePopup = isPopupFlow && (data.quiz_revision === 'qualified_v3' || isMeetingPopup);
  const isQualifiedPopup = isPopupFlow && (data.quiz_revision === 'qualified_v2' || isSimplePopup);
  const popupRevenue = isSimplePopup
    ? {under_10k:'Under $10k','10k_25k':'$10k - $25k','25k_50k':'$25k - $50k','50k_100k':'$50k - $100k','100k_plus':'$100k+'}
    : isQualifiedPopup
    ? {under_10k:'Under $10k','10k_25k':'$10k - $25k','25k_50k':'$25k - $50k','50k_plus':'$50k+'}
    : {under_10k:'Under $10k','10k_20k':'$10k - $20k','30k_50k':'$30k - 50k','50k_plus':'$50k+'};
  const popupTrades = {remodeling:'Remodeling',junk_removal:'Junk Removal / Demolition',other_service:'Other',masonry_hardscaping:'Masonry',roofing:'Roofing',hvac:'HVAC',mechanical_trades:'Plumbing/Electrical'};
  const popupUrgency = {ready_now:'Right now',within_30_days:'Within 30 days',just_exploring:'Just looking'};
  const isOctoberFlow = data.funnel_version === 'service_business_oct26';
  const isContractorInvestment = isOctoberFlow && data.quiz_revision === 'contractor_qualified_v2';
  const isContractorQualified = isOctoberFlow && (data.quiz_revision === 'contractor_qualified_v1' || isContractorInvestment);
  const contractorTrades = {remodeling:'Kitchen, bathroom, or full home remodeling',construction_roofing:'General contractor',masonry_hardscaping:'Masonry, concrete, or hardscaping',roofing_siding:'Roofing, siding, or windows',mechanical_trades:'HVAC, plumbing, or electrical'};
  const contractorRevenue = {'15k_30k':'$15k to $30k','30k_60k':'$30k to $60k','60k_100k':'$60k to $100k','100k_plus':'Over $100k'};
  const contractorReadiness = {ready_now:'As soon as possible',within_30_days:'Within the next 30 days',one_to_three_months:'In 1 to 3 months'};
  const isTerritoryFlow = data.funnel_version === 'territory_booking_v1';
  const isCapacityFlow = data.funnel_version === 'service_business_v3';
  const isBathroomOffer = isCapacityFlow && data.question_set === 'bathroom_estimates';
  const isGeneralEstimateOffer = isCapacityFlow && data.question_set === 'home_service_estimates';
  const isHighTicketOffer = isCapacityFlow && data.question_set === 'high_ticket_estimates' && data.quiz_revision === 'high_ticket_v1';
  const highTicketServices = {interior_remodeling:'Interior Remodeling',outdoor_services:'Decks & Patios',flooring_coatings:'Epoxy & Concrete',mechanical_trades:'HVAC / Electrical',other_service:'Other'};
  const isEstimateOffer = isBathroomOffer || isGeneralEstimateOffer || isHighTicketOffer;
  const isBathroomReadiness = (isBathroomOffer || isHighTicketOffer) && data.readiness != null;
  const isNoZipBathroomQuiz = isHighTicketOffer || (isBathroomOffer && data.quiz_revision === 'challenge_v3');
  const isShortBathroomQuiz = isHighTicketOffer || (isBathroomOffer && (data.quiz_revision === 'challenge_v2' || isNoZipBathroomQuiz));
  const isBathroomChallenge = isHighTicketOffer || (isBathroomOffer && (isShortBathroomQuiz || data.quiz_revision === 'challenge_v1' || data.biggest_gap != null));
  const isBathroomProjectValue = isBathroomOffer && (data.average_project_value != null || data.quiz_revision === 'project_value_v1');
  const isConstructionApplication = data.readiness != null;
  if(isSimplePopup) {
    if(!isChoice(popupTrades,data.main_trade) || !isChoice(popupRevenue,data.monthly_revenue_band) || !isChoice(popupUrgency,data.project_urgency)) return send(res,400,{error:'Please complete the qualification questions.'});
    if(isMeetingPopup) {
      if(data.meeting_commitment !== 'yes' || data.application_stage !== 'complete') return send(res,400,{error:'Please confirm you can attend the meeting before continuing.'});
      if(data.investment_ready != null || data.partner_email != null) return send(res,400,{error:'Invalid qualification answers'});
    } else {
      if(!['yes','partner_approval'].includes(data.investment_ready) || data.application_stage !== 'complete') return send(res,400,{error:'Please confirm your readiness to invest before continuing.'});
      if(data.investment_ready === 'partner_approval' && (!validText(data.partner_email,200,5) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.partner_email.trim()))) return send(res,400,{error:'Please provide your business partner’s email.'});
      if(data.investment_ready === 'yes' && data.partner_email != null) return send(res,400,{error:'Invalid partner email'});
    }
    if(['monthly_revenue','capacity','readiness','biggest_gap','biggest_gaps','monthly_inquiries','project_type'].some(key=>data[key]!=null)) return send(res,400,{error:'Invalid qualification answers'});
  } else if(isQualifiedPopup) {
    const complete = data.application_stage === 'complete';
    if(!isChoice(popupTrades,data.main_trade) || !isChoice(popupRevenue,data.monthly_revenue_band)) return send(res,400,{error:'This business is not currently eligible for the program.'});
    if(data.monthly_revenue_band === 'under_10k' ? data.investment_ready !== 'yes' : data.investment_ready != null) return send(res,400,{error:'Please confirm your readiness to invest before continuing.'});
    if(!['contact_captured','complete'].includes(data.application_stage) || (complete && (!isChoice(popupUrgency,data.project_urgency) || data.meeting_commitment !== 'yes' || !data.submission_id || !data.edit_token))) return send(res,400,{error:'Please complete the qualification questions.'});
    if(!complete && (data.meeting_commitment != null || (data.project_urgency != null && !isChoice(popupUrgency,data.project_urgency)))) return send(res,400,{error:'Invalid qualification answers'});
    if(['monthly_revenue','capacity','readiness','biggest_gap','biggest_gaps','monthly_inquiries','project_type'].some(key=>data[key]!=null)) return send(res,400,{error:'Invalid qualification answers'});
  } else if(isPopupFlow) {
    if(!['yes','no'].includes(data.available_for_estimates) || !isChoice(popupRevenue,data.monthly_revenue_band) || data.meeting_commitment !== 'yes') return send(res,400,{error:'Please complete all three questions before continuing.'});
    if(['monthly_revenue','capacity','readiness','biggest_gap','biggest_gaps','monthly_inquiries','project_type','submission_id','edit_token'].some(key=>data[key]!=null)) return send(res,400,{error:'Invalid qualification answers'});
  } else if(isContractorQualified) {
    if(!isChoice(contractorTrades,data.project_type) || !isChoice(contractorRevenue,data.monthly_revenue) || !isChoice(contractorReadiness,data.readiness)) return send(res,400,{error:'Your business does not currently meet the program requirements.'});
    if(isContractorInvestment) {
      if(!['yes','partner_approval'].includes(data.investment_ready)) return send(res,400,{error:'Please confirm your readiness to invest before continuing.'});
      if(data.investment_ready === 'partner_approval' && (!validText(data.partner_email,200,5) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.partner_email.trim()))) return send(res,400,{error:'Please provide your business partner’s email.'});
      if(data.investment_ready === 'yes' && data.partner_email != null) return send(res,400,{error:'Invalid partner email'});
    }
    if(['biggest_gap','biggest_gaps','capacity','monthly_inquiries','investment_readiness','monthly_bathroom_remodels'].some(key=>data[key]!=null)) return send(res,400,{error:'Invalid qualification answers'});
  } else if(isOctoberFlow) {
    if(!['junk_removal','tree_service','landscaping','hvac','plumbing','electrical','roofing','remodeling','cleaning','painting','auto_detailing','pressure_washing','masonry_hardscaping','other_service'].includes(data.project_type)) return send(res,400,{error:'Please select your service business type'});
    if(!['not_enough_leads','missed_calls','low_conversion','poor_follow_up','online_presence','operations','inconsistent_growth'].includes(data.biggest_gap)) return send(res,400,{error:'Please select your biggest challenge'});
    if(!['ready_now','within_30_days','one_to_three_months','just_exploring'].includes(data.readiness)) return send(res,400,{error:'Please confirm when you want to improve your business'});
  } else if(isTerritoryFlow) {
    if(typeof data.service_area !== 'string' || !/^[0-9]{5}$/.test(data.service_area.trim())) return send(res,400,{error:'Please enter a 5-digit ZIP code'});
    if(!['under_20k','20k_50k','50k_100k','100k_plus'].includes(data.monthly_revenue)) return send(res,400,{error:'Please choose your monthly sales range'});
    if(data.project_type !== 'remodeling' || ['monthly_inquiries','capacity','readiness','biggest_gap','biggest_gaps','monthly_bathroom_remodels'].some(key=>data[key]!=null)) return send(res,400,{error:'Invalid qualification answers'});
  } else if(isEstimateOffer) {
    if(isHighTicketOffer && !isChoice(highTicketServices,data.project_type)) return send(res,400,{error:'Please choose your service category'});
    if(isGeneralEstimateOffer && !['construction_roofing','mechanical_trades','outdoor_services','flooring_coatings','junk_cleaning','other_service'].includes(data.project_type)) return send(res,400,{error:'Please choose your service category'});
    if(isBathroomOffer && !isChoice(bathroomAnswers.remodels,data.monthly_bathroom_remodels)) return send(res,400,{error:'Please select how many bathroom remodels you do each month'});
    if(isBathroomChallenge) {
      if(!isChoice(bathroomAnswers.challenge,data.biggest_gap)) return send(res,400,{error:'Please select your biggest challenge'});
      if(!isBathroomReadiness) return send(res,400,{error:'Please choose when you want to start getting more projects'});
      if(!isNoZipBathroomQuiz && !/^\d{5}$/.test(String(data.service_area||'').trim())) return send(res,400,{error:'Please enter your 5-digit ZIP code'});
    } else if(isBathroomProjectValue) {
      if(!isChoice(bathroomAnswers.projectValue,data.average_project_value)) return send(res,400,{error:'Please select your average bathroom project value'});
      if(!isBathroomReadiness || !/^\d{5}$/.test(String(data.service_area||'').trim())) return send(res,400,{error:'Please enter your 5-digit ZIP code and start date'});
    } else if(!validText(data.service_area,150,2)) return send(res,400,{error:'Please enter your city or ZIP and how far you travel'});
    if((!isShortBathroomQuiz || data.monthly_revenue != null) && !isChoice(bathroomAnswers.revenue,data.monthly_revenue)) return send(res,400,{error:'Please select your monthly business revenue'});
    if(isBathroomReadiness) {
      if(!isChoice(bathroomAnswers.readiness,data.readiness) || data.capacity != null) return send(res,400,{error:'Please choose when you want to start getting more projects'});
    } else if(!isChoice(bathroomAnswers.capacity,data.capacity)) return send(res,400,{error:'Please choose whether you can handle more work'});
  } else if(isConstructionApplication) {
    if(!allowed.readiness.includes(data.readiness)) return send(res,400,{error:'Please confirm when you are ready to get started'});
    if(!allowed.project_type.includes(data.project_type)) return send(res,400,{error:'Please select your business service'});
  } else if(!allowed.monthly_inquiries.includes(data.monthly_inquiries)) {
    return send(res,400,{error:'Please complete the qualification questions'});
  }
  if(data.project_type != null && !allowed.project_type.includes(data.project_type)) return send(res,400,{error:'Invalid business type'});
  // Require the current four revenue bands for service-business funnels.
  if(!isEstimateOffer && ['service_business_v2','service_business_v3'].includes(data.funnel_version) && !['5k_10k','10k_30k','30k_60k','60k_100k'].includes(data.monthly_revenue)) return send(res,400,{error:'Please select your monthly business revenue'});
  if(isCapacityFlow && !isEstimateOffer && !['interior_remodeling','roofing','masonry_hardscaping','landscaping','junk_removal','construction_roofing','mechanical_trades','outdoor_services','flooring_coatings','junk_cleaning','other_service'].includes(data.project_type)) return send(res,400,{error:'Please choose your service category'});
  if(isCapacityFlow && !isEstimateOffer && !['0','1_2','3_5','6_10','10_plus'].includes(data.capacity)) return send(res,400,{error:'Please choose how many additional projects you can take on'});
  if(data.monthly_inquiries != null && !allowed.monthly_inquiries.includes(data.monthly_inquiries)) return send(res,400,{error:'Invalid lead volume'});
  // Allow legacy open forms to send these fields, but never require them.
  for(const key of ['monthly_revenue','capacity']) if(!isEstimateOffer && data[key] != null && !allowed[key].includes(data[key])) return send(res,400,{error:'Invalid qualification answer'});
  const gaps = Array.isArray(data.biggest_gaps) ? [...new Set(data.biggest_gaps)] : (typeof data.biggest_gap === 'string' ? [data.biggest_gap] : []);
  if((!isPopupFlow && !isCapacityFlow && !isTerritoryFlow && !isContractorQualified && !gaps.length) || gaps.length > allowed.biggest_gap.length || !gaps.every(value=>typeof value==='string' && allowed.biggest_gap.includes(value))){
    return send(res,400,{error:'Select at least one business challenge'});
  }
  // Support a single Name field while remaining compatible with older saved forms.
  const enteredName = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g,' ') : '';
  if(typeof data.name === 'string' && !validText(enteredName,160)) return send(res,400,{error:'Please enter your name'});
  const namePieces = enteredName ? enteredName.split(' ') : [];
  const firstName = enteredName ? namePieces.shift() : limited(data.first_name,80);
  const lastName = enteredName ? namePieces.join(' ') : limited(data.last_name,80);
  const serviceArea = limited(data.service_area,150);
  if(!validText(firstName,80) || (lastName && !validText(lastName,80)) || !validText(data.business_name,150,2)) return send(res,400,{error:'Please provide valid contact details'});
  if(data.service_area != null && serviceArea && !validText(serviceArea,150,2)) return send(res,400,{error:'Invalid service area'});
  if(!validText(data.email,200,5)|| !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) return send(res,400,{error:'Please use a valid business email'});
  // Accept either a 10-digit US number or a +1-prefixed autofill value.
  const digits = limited(data.phone,30).replace(/\D/g,'');
  const nationalPhone = digits.length===11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if(!/^\d{10}$/.test(nationalPhone)) return send(res,400,{error:'Please use a valid 10-digit US phone number'});
  const normalizedPhone = '+1' + nationalPhone;
  if(data.consent !== true) return send(res,400,{error:'Contact permission is required'});
  if(data.website != null && !validText(data.website,250,0)) return send(res,400,{error:'Invalid website'});
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!url || !key) {
    console.error('Funnel application storage environment is not configured');
    return send(res,503,{error:'Application service unavailable'});
  }
  const isEdit = Boolean(data.submission_id || data.edit_token);
  const uuidRx = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(isEdit && (!uuidRx.test(data.submission_id||'') || !uuidRx.test(data.edit_token||''))) return send(res,400,{error:'Invalid edit session'});
  const submissionId = isEdit ? data.submission_id : randomUUID();
  const editToken = isEdit ? data.edit_token : randomUUID();
  const adId = value => typeof value==='string' && /^\d{5,30}$/.test(value) ? value : null;
  const adAttribution = {
    ad_id:adId(data.ad_id),
    adset_id:adId(data.adset_id),
    ad_placement:typeof data.ad_placement==='string' && /^[\w-]{1,100}$/.test(data.ad_placement) ? data.ad_placement : null
  };
  const engagement = (isSimplePopup || isOctoberFlow) ? normalizeEngagement(data.engagement) : null;
  const payload = {
    first_name:firstName,
    last_name:lastName||null,
    business_name:limited(data.business_name,150),
    email:limited(data.email,200).toLowerCase(),
    phone:normalizedPhone,
    service_area:serviceArea||null,
    website:data.website?limited(data.website,250):null,
    project_type:isQualifiedPopup?data.main_trade:isPopupFlow?'remodeling':isBathroomOffer?'bathrooms':(data.project_type??'junk_removal'),monthly_revenue:data.monthly_revenue??null,monthly_inquiries:isEstimateOffer?null:(data.monthly_inquiries??null),readiness:isQualifiedPopup?(data.project_urgency??null):isBathroomReadiness?data.readiness:(isEstimateOffer?null:(data.readiness??null)),
    biggest_gap:isBathroomChallenge?data.biggest_gap:(isCapacityFlow?null:(gaps[0]??null)),biggest_gaps:isBathroomChallenge?[data.biggest_gap]:(isCapacityFlow?[]:gaps),capacity:isBathroomReadiness?null:(isEstimateOffer?bathroomAnswers.capacityStorage[data.capacity]:(data.capacity??null)),consent:true,source:'home_services_funnel',
    ...(isPopupFlow?{popup_qualification:isQualifiedPopup?{
      quiz_revision:isSimplePopup?data.quiz_revision:'qualified_v2',
      main_trade:data.main_trade,
      monthly_revenue_band:data.monthly_revenue_band,
      investment_ready:isMeetingPopup?null:(isSimplePopup || data.monthly_revenue_band === 'under_10k' ? data.investment_ready : null),
      ...(isSimplePopup?{partner_email:data.investment_ready==='partner_approval'?limited(data.partner_email,200).toLowerCase():null}:{}),
      project_urgency:data.project_urgency??null,
      meeting_commitment:data.meeting_commitment??null,
      application_stage:data.application_stage,
      ...(engagement?{engagement_v1:engagement}:{})
    }:{
      available_for_estimates:data.available_for_estimates,
      monthly_revenue_band:data.monthly_revenue_band,
      meeting_commitment:data.meeting_commitment
    }}:{}),
    ...(isContractorQualified?{popup_qualification:{quiz_revision:data.quiz_revision,...(isContractorInvestment?{investment_ready:data.investment_ready,partner_email:data.investment_ready==='partner_approval'?limited(data.partner_email,200).toLowerCase():null}:{}),main_trade:data.project_type,monthly_revenue_band:data.monthly_revenue,project_urgency:data.readiness,application_stage:'complete',...(engagement?{engagement_v1:engagement}:{})}}:isOctoberFlow && engagement?{popup_qualification:{engagement_v1:engagement}}:{}),
    ...(isBathroomOffer?{monthly_bathroom_remodels:data.monthly_bathroom_remodels}:{}),
    ...(isBathroomProjectValue?{average_project_value:data.average_project_value}:{}),
    utm_source:limited(data.utm_source,100)||null,
    utm_medium:limited(data.utm_medium,100)||null,
    utm_campaign:limited(data.utm_campaign,100)||null
  };
  try {
    const headers = {'Content-Type':'application/json','apikey':key,'Prefer':'return=minimal'};
    if(!key.startsWith('sb_publishable_'))headers.Authorization='Bearer '+key;
    const endpoint = url.replace(/\/$/,'') + (isEdit ? '/rest/v1/rpc/update_remodel_funnel_application' : '/rest/v1/remodel_funnel_leads');
    const body = isEdit
      ? {p_id:submissionId,p_token:editToken,p_data:payload}
      : {...payload,...Object.fromEntries(Object.entries(adAttribution).filter(([,value])=>value)),id:submissionId,edit_token:editToken};
    const upstream = await fetch(endpoint,{
      method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(9000)
    });
    if(!upstream.ok) {
      console.error('Database write failed, status:',upstream.status);
      return send(res,502,{error:'Unable to save application right now'});
    }
    if(isEdit && (await upstream.text()).trim() !== 'true') {
      return send(res,409,{error:'This editing session expired. Please refresh and submit again.'});
    }

    // A GoHighLevel incoming webhook is a server-to-server integration.
    // Keep its URL out of the public webpage and never send the edit token.
    const webhookUrl = process.env.GHL_LEAD_WEBHOOK_URL;
    if(webhookUrl) {
      const {engagement_v1: _privateEngagement, ...popupWebhookQualification} = payload.popup_qualification || {};
      const webhookPayload = {
        event_type: isEdit ? 'application_updated' : 'application_submitted',
        submission_id: submissionId,
        first_name: payload.first_name,
        last_name: payload.last_name,
        name: [payload.first_name,payload.last_name].filter(Boolean).join(' '),
        email: payload.email,
        phone: payload.phone,
        company_name: payload.business_name,
        business_name: payload.business_name,
        service_area: payload.service_area,
        website: payload.website,
        project_type: payload.project_type,
        monthly_revenue: payload.monthly_revenue,
        monthly_revenue_text: isContractorQualified?contractorRevenue[data.monthly_revenue]:isPopupFlow?popupRevenue[data.monthly_revenue_band]:isEstimateOffer?(bathroomAnswers.revenue[data.monthly_revenue]??null):({under_20k:'Under $20,000', '20k_50k':'$20,000–$49,999','50k_100k':'$50,000–$99,999', '100k_plus':'$100,000+', '5k_10k':'$5,000–$10,000', '10k_30k':'$10,000–$30,000', '30k_60k':'$30,000–$60,000', '60k_100k':'$60,000–$100,000'}[payload.monthly_revenue] || payload.monthly_revenue),
        monthly_inquiries: payload.monthly_inquiries,
        readiness: payload.readiness,
        readiness_text: isContractorQualified?contractorReadiness[data.readiness]:isQualifiedPopup?(popupUrgency[data.project_urgency]??null):isOctoberFlow?({ready_now:'As soon as possible',within_30_days:'Within the next 30 days',one_to_three_months:'In 1–3 months',just_exploring:'Just exploring for now'}[payload.readiness]||null):isBathroomReadiness?bathroomAnswers.readiness[data.readiness]:({ready_now:'Yes, ready to implement',need_details:'Open to learning more',not_ready:'Not ready right now'}[payload.readiness] || null),
        construction_type_text: isContractorQualified?contractorTrades[data.project_type]:isQualifiedPopup?popupTrades[data.main_trade]:isHighTicketOffer?highTicketServices[payload.project_type]:isOctoberFlow&&payload.project_type==='masonry_hardscaping'?'Masonry':{kitchens:'Kitchen Remodeling',bathrooms:'Bathroom Remodeling',both:'Kitchens & Bathrooms',remodeling:'Construction / Remodeling',roofing:'Roofing',roofing_siding:'Roofing / Siding',masonry_hardscaping:'Masonry / Hardscaping',interior_remodeling:'Interior Remodeling',hvac:'HVAC',landscaping:'Landscaping',epoxy_coatings:'Epoxy / Concrete Coatings',flooring:'Flooring',plumbing:'Plumbing',electrical:'Electrical',tree_service:'Tree Services',junk_removal:'Junk Removal',cleaning:'Cleaning',restoration:'Restoration',painting:'Painting',pressure_washing:'Pressure Washing',pest_control:'Pest Control',garage_doors:'Garage Doors',auto_detailing:'Auto Detailing',other_home_service:'Other Home Service',other_service:'Other Service Business',construction_roofing:'Construction / Remodeling / Roofing',mechanical_trades:'HVAC / Plumbing / Electrical',outdoor_services:'Landscaping / Tree / Outdoor Services',flooring_coatings:'Flooring / Epoxy / Concrete',junk_cleaning:'Junk Removal / Cleaning'}[payload.project_type] || null,
        remodeling_type_text: {kitchens:'Kitchen Remodeling',bathrooms:'Bathroom Remodeling',both:'Kitchens & Bathrooms'}[payload.project_type] || null,
        ...(isContractorQualified?{service_business_type_text:contractorTrades[data.project_type]}:isOctoberFlow?{service_business_type_text:{junk_removal:'Junk Removal',tree_service:'Tree Service',landscaping:'Landscaping / Lawn Care',hvac:'HVAC',plumbing:'Plumbing',electrical:'Electrical',roofing:'Roofing',remodeling:'Remodeling / Construction',masonry_hardscaping:'Masonry',cleaning:'Cleaning',painting:'Painting',auto_detailing:'Auto Detailing',pressure_washing:'Pressure Washing',other_service:'Other Service Business'}[payload.project_type] || payload.project_type}:{}),
        service_type_text: isContractorQualified?contractorTrades[data.project_type]:isQualifiedPopup?popupTrades[data.main_trade]:isHighTicketOffer?highTicketServices[payload.project_type]:isOctoberFlow&&payload.project_type==='masonry_hardscaping'?'Masonry':{kitchens:'Kitchen Remodeling',bathrooms:'Bathroom Remodeling',both:'Kitchens & Bathrooms',remodeling:'Construction / Remodeling',roofing:'Roofing',roofing_siding:'Roofing / Siding',masonry_hardscaping:'Masonry / Hardscaping',interior_remodeling:'Interior Remodeling',hvac:'HVAC',landscaping:'Landscaping',epoxy_coatings:'Epoxy / Concrete Coatings',flooring:'Flooring',plumbing:'Plumbing',electrical:'Electrical',tree_service:'Tree Services',junk_removal:'Junk Removal',cleaning:'Cleaning',restoration:'Restoration',painting:'Painting',pressure_washing:'Pressure Washing',pest_control:'Pest Control',garage_doors:'Garage Doors',auto_detailing:'Auto Detailing',other_home_service:'Other Home Service',other_service:'Other Service Business',construction_roofing:'Construction / Remodeling / Roofing',mechanical_trades:'HVAC / Plumbing / Electrical',outdoor_services:'Landscaping / Tree / Outdoor Services',flooring_coatings:'Flooring / Epoxy / Concrete',junk_cleaning:'Junk Removal / Cleaning'}[payload.project_type] || payload.project_type,
        biggest_gap: payload.biggest_gap,
        biggest_gaps: payload.biggest_gaps,
        biggest_gaps_text: isBathroomChallenge?bathroomAnswers.challenge[data.biggest_gap]:payload.biggest_gaps.join(', '),
        biggest_gap_display: isOctoberFlow?({not_enough_leads:'Not enough leads or inquiries',missed_calls:'Missing calls and opportunities',low_conversion:'Turning leads into paying customers',poor_follow_up:'Following up with leads',online_presence:'Website or online visibility',operations:'Managing leads and daily operations',inconsistent_growth:'Inconsistent customer flow'}[payload.biggest_gap]||payload.biggest_gap):isBathroomChallenge?bathroomAnswers.challenge[data.biggest_gap]:({not_enough_leads:'Not enough homeowner inquiries',lead_quality:'Too many price shoppers',low_conversion:'Consultations not becoming jobs',poor_follow_up:'Estimates and leads go cold',inconsistent_growth:'Unpredictable project pipeline'}[payload.biggest_gap] || payload.biggest_gap),
        capacity: payload.capacity,
        capacity_text: isBathroomReadiness?null:isEstimateOffer?bathroomAnswers.capacity[data.capacity]:({yes:'Has room for more jobs',limited:'Limited availability',booked_out:'Fully booked',unsure:'Not sure','0':'0 additional projects','1_2':'1–2 additional projects','3_5':'3–5 additional projects','6_10':'6–10 additional projects', '10_plus':'10+ additional projects'}[payload.capacity] || payload.capacity),
        ...(isBathroomOffer?{monthly_bathroom_remodels:payload.monthly_bathroom_remodels,monthly_bathroom_remodels_text:bathroomAnswers.remodels[payload.monthly_bathroom_remodels]}:{}),
        ...(isBathroomProjectValue?{average_project_value:payload.average_project_value,average_project_value_text:bathroomAnswers.projectValue[payload.average_project_value]}:{}),
        consent: true,
        ...(isQualifiedPopup ? {main_trade_text:popupTrades[data.main_trade],project_urgency_text:popupUrgency[data.project_urgency]??null,investment_ready_text:isMeetingPopup?null:isSimplePopup?(data.investment_ready==='partner_approval'?'Yes, requires business partner approval':'Yes, ready if a good fit'):data.investment_ready==='yes'?'Yes, ready to invest $1,500–$2,000 per month':null} : {}),
        ...(isPopupFlow ? {...popupWebhookQualification, ...(isMeetingPopup?{meeting_commitment_text:'Yes'}:{}), monthly_revenue_text:popupRevenue[data.monthly_revenue_band], utm_content:limited(data.utm_content,100)||null, campaign_id:adId(data.campaign_id)} : {}),
        ...(isContractorQualified ? {...popupWebhookQualification,utm_content:limited(data.utm_content,100)||null,campaign_id:adId(data.campaign_id),utm_term:limited(data.utm_term,100)||null,main_trade_text:contractorTrades[data.project_type],monthly_revenue_text:contractorRevenue[data.monthly_revenue],project_urgency_text:contractorReadiness[data.readiness],qualification_status:'qualified',...(isContractorInvestment?{investment_ready_text:data.investment_ready==='partner_approval'?"Yes, but I need my business partner's approval":"Yes, I'm ready to invest $297"}: {})} : isOctoberFlow ? {utm_content:limited(data.utm_content,100)||null,campaign_id:adId(data.campaign_id),utm_term:limited(data.utm_term,100)||null,main_trade:payload.project_type,main_trade_text:({junk_removal:'Junk Removal',tree_service:'Tree Service',landscaping:'Landscaping / Lawn Care',hvac:'HVAC',plumbing:'Plumbing',electrical:'Electrical',roofing:'Roofing',remodeling:'Remodeling / Construction',masonry_hardscaping:'Masonry',cleaning:'Cleaning',painting:'Painting',auto_detailing:'Auto Detailing',pressure_washing:'Pressure Washing',other_service:'Other Service Business'}[payload.project_type]||payload.project_type),project_urgency:payload.readiness,project_urgency_text:({ready_now:'As soon as possible',within_30_days:'Within the next 30 days',one_to_three_months:'In 1–3 months',just_exploring:'Just exploring for now'}[payload.readiness]||null),application_stage:'complete'} : {}),
        ...(isTerritoryFlow ? {service_zip: payload.service_area, qualification_status: payload.monthly_revenue === 'under_20k' ? 'under_20k_review' : '20k_plus'} : {}),
        source: ['service_business_v2','service_business_v3','service_business_oct26'].includes(data.funnel_version) ? 'Ignite Service Business Funnel' : (['kitchens','bathrooms','both'].includes(payload.project_type) ? 'Ignite Kitchen & Bath Funnel' : 'Ignite Home Services Funnel'),
        funnel_version: ['ignite_popup_dec18','territory_booking_v1','service_business_v2','service_business_v3','service_business_oct26'].includes(data.funnel_version) ? data.funnel_version : null,
        utm_source: payload.utm_source,
        utm_medium: payload.utm_medium,
        utm_campaign: payload.utm_campaign,
        ...Object.fromEntries(Object.entries(adAttribution).filter(([,value])=>value)),
        // Facebook ad click ID used for downstream CRM conversion attribution.
        // Only attach to the consented GHL webhook, without modifying Supabase schema.
        fbclid: limited(data.fbclid,500)||null
      };
      try {
        const hookResponse = await fetch(webhookUrl,{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify(webhookPayload),
          signal:AbortSignal.timeout(6000)
        });
        if(!hookResponse.ok) console.error('GoHighLevel webhook delivery returned:',hookResponse.status);
      } catch (hookError) {
        console.error('GoHighLevel webhook delivery failed:',hookError?.name || 'UnknownError');
      }
    } else {
      console.error('GoHighLevel webhook environment variable not configured');
    }

    return send(res,isEdit?200:201,{ok:true,submission_id:submissionId,edit_token:editToken});
  } catch(err) {
    console.error('Application submission failed:',err?.name || 'UnknownError');
    return send(res,503,{error:'Unable to save application right now'});
  }
};