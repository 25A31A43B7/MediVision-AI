export type PageId =
  | 'home'
  | 'search'
  | 'medicine'
  | 'compare'
  | 'body3d'
  | 'assistant'
  | 'scanner'
  | 'saved'
  | 'sources'
  | 'about'
  | 'contact'
  | 'auth'
  | 'dashboard'
  | 'admin';

export type Language = 'en' | 'te' | 'hi';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  preferred_language?: Language;
  created_at?: string;
}

export interface Category {
  id: number;
  slug: string;
  name: string;
  description: string;
  icon_key: string;
  medicine_count?: number;
}

export interface MedicalSource {
  id: number;
  name: string;
  short_name: string;
  region: string;
  source_type: string;
  url: string;
  api_endpoint: string | null;
  integration_status: string;
  notes: string;
  last_checked_at: string | null;
}

export interface Manufacturer {
  id: number;
  name: string;
  country: string;
  official_url: string;
  notes: string;
}

export interface IntegrationStatus {
  id: string;
  name: string;
  region: string;
  configured: boolean;
  mode: 'live_public_api' | 'credentials_required' | 'official_portal_only';
  required_env: string[];
  official_url: string;
  message: string;
}

export interface AdmeNotes {
  administration?: string;
  absorption?: string;
  distribution?: string;
  metabolism?: string;
  excretion?: string;
  target_organs?: string[];
}

export interface Medicine {
  id: number;
  slug: string;
  name: string;
  brand_name: string;
  generic_name: string;
  category_slug: string;
  active_ingredients: string;
  composition: string;
  strength: string;
  available_forms: string;
  route: string;
  pack_size: string;
  manufacturer_id: number | null;
  manufacturer_name: string | null;
  rx_required: boolean;
  uses: string;
  benefits: string;
  mechanism_of_action: string;
  side_effects: string;
  serious_side_effects: string;
  precautions: string;
  contraindications: string;
  drug_interactions: string;
  food_interactions: string;
  warnings: string;
  storage: string;
  dosage_info: string;
  pregnancy_warning: string;
  faqs: Array<{ q: string; a: string }>;
  indian_approval_status: string;
  intl_reference_status: string;
  adme_notes: AdmeNotes;
  publication_status: string;
  overall_verification_status: string;
  version: number;
  source_summary: string;
  created_at: string;
  updated_at: string;
  saved_at?: string;
  match_type?: 'Exact Match' | 'Active Ingredient Match' | 'Possible Match' | 'Possible / Unverified Salt Match';
  match_reason?: string;
  match_score?: number;
}

export interface QueryNormalization {
  original_query: string;
  base_query: string;
  detected_suffixes: Array<{ suffix: string; hint: string }>;
  salt_clues: string[];
  was_normalized: boolean;
}

export interface FieldVerification {
  id: number;
  medicine_id: number;
  field_name: string;
  source_organization: string;
  source_title: string;
  source_url: string;
  source_type: string;
  reference_id: string | null;
  retrieved_at: string;
  last_verified_at: string | null;
  status: 'Verified' | 'Partially Verified' | 'Pending Verification' | 'Source Unavailable' | 'Conflicting Information';
  conflict_note: string | null;
}

export interface MedicinePrice {
  id: number;
  medicine_id: number;
  price_type: string;
  pharmacy_provider_id: number | null;
  pharmacy_name?: string | null;
  mrp_inr: number | null;
  selling_price_inr: number | null;
  nppa_ceiling_inr: number | null;
  pack_size: string | null;
  price_per_unit_inr: number | null;
  discount_percent: number | null;
  availability_status: string;
  product_url: string | null;
  source_name: string;
  source_url: string;
  retrieved_at: string;
  is_live_verified: number;
  note: string;
}

export interface BuyLink {
  pharmacy_id: number;
  pharmacy_name: string;
  integration_status: string;
  is_verified_product_link: boolean;
  listing_label: string;
  url: string;
  price_inr: number | null;
  mrp_inr: number | null;
  availability_status: string;
  requires_prescription: boolean;
  note: string;
}

export interface EquivalentMatch {
  medicine_id: number;
  slug: string;
  name: string;
  generic_name: string;
  strength: string;
  available_forms: string;
  match_type: string;
  reason: string;
}

export interface MedicineDetailResponse {
  medicine: Medicine;
  field_verifications: FieldVerification[];
  prices: MedicinePrice[];
  buy_links: BuyLink[];
  equivalents: EquivalentMatch[];
  is_saved: boolean;
  version_history: Array<{ id: number; version: number; changed_by: string; change_reason: string; created_at: string }>;
}

export interface ChatCitation {
  title: string;
  url: string;
  note: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: ChatCitation[];
  is_emergency?: boolean;
  confidence_label?: string;
  follow_up_questions?: string[];
  missing_info_note?: string;
  created_at: string;
}

export interface ScanExtraction {
  extracted_name: string;
  brand_name?: string | null;
  generic_name?: string | null;
  active_ingredients?: string | null;
  composition?: string | null;
  strength?: string | null;
  dosage_form?: string | null;
  manufacturer?: string | null;
  expiry_date?: string | null;
  batch_number?: string | null;
  confidence: 'High' | 'Medium' | 'Low' | 'Unreadable';
  visible_text_summary: string;
  warnings_visible?: string | null;
}

export interface DiscoveryQueueItem {
  id: number;
  source_name: string;
  source_url: string;
  reference_id: string | null;
  discovered_name: string;
  generic_name: string | null;
  brand_name: string | null;
  strength: string | null;
  dosage_form: string | null;
  manufacturer: string | null;
  active_ingredients: string | null;
  duplicate_of_medicine_id: number | null;
  similarity_reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  discovered_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
}
