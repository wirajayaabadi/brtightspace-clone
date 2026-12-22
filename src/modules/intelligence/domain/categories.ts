/**
 * Place groups and their relation to the eleven Pertamina business categories. Pure module.
 *
 * Source categories are the `basic_category` values of Overture Maps places. One place belongs to
 * at most one group. The grouping and the relation table are analysis parameters proposed for the
 * demo (status: Proposed, see SCORING_METHODOLOGY.md); they are data, not policy, and are stored
 * with every enrichment version so an old result can still be explained.
 */

export const TAXONOMY_VERSION = "poi-groups-v1";

/** Groups that stand for a kind of business a tenant could run at a station. */
export const SUPPLY_GROUPS = {
  fnb: ["restaurant", "cafe", "coffee_shop", "casual_eatery", "fast_food_restaurant", "food_truck_stand", "food_and_drink", "bar", "non_alcoholic_beverage_venue",
    "smoothie_juice_bar", "food_court", "food_service", "lounge"],
  cstore: ["convenience_store", "food_and_beverage_store", "superstore", "discount_store", "warehouse_club_store", "market", "farmers_market"],
  auto: ["automotive_service", "vehicle_service", "vehicle_parts_store"],
  bank: ["bank_or_credit_union", "atm", "financial_service"],
  courier: ["shipping_or_delivery_service"],
  pharmacy: ["pharmacy_and_drug_store"],
  laundry: ["laundry_service"],
  beauty: ["personal_or_beauty_service", "personal_care_and_beauty_store"],
  fuel: ["gas_station", "fueling_station"],
  ev: ["ev_charging_station"],
} as const;

/** Groups that bring people to a place: the demand generators. */
export const GENERATOR_GROUPS = {
  campus: ["college_university", "campus_building", "research_institute"],
  school: ["elementary_school", "middle_school", "high_school", "preschool", "place_of_learning", "education", "specialty_school", "tutoring_service", "educational_service",
    "library", "educational_facility"],
  office: ["corporate_or_business_office", "government_office", "government_department", "professional_service", "b2b_service", "b2b_office_and_professional_service",
    "attorney_or_law_firm", "legal_service", "media_service", "technical_service", "design_service", "courthouse", "embassy", "b2b_science_and_technology_service",
    "telecommunications_service", "real_estate_service"],
  shopping: ["shopping_mall", "department_store", "shopping", "fashion_and_apparel_store", "electronics_store", "hardware_home_and_garden_store", "specialty_store",
    "sporting_goods_store", "books_music_and_video_store", "toys_and_games_store", "flowers_and_gifts_store", "arts_crafts_and_hobby_store", "second_hand_store", "office_supply_store"],
  tourism: ["hotel", "lodging", "resort", "private_lodging", "bed_and_breakfast", "inn", "campground", "historic_site", "beach", "museum", "amusement_park", "national_park", "zoo",
    "aquarium", "monument", "art_gallery", "travel_service", "waterfall", "hot_springs", "nature_reserve", "cultural_center", "theatre_venue", "garden", "movie_theater"],
  industry: ["manufacturer", "supplier_or_distributor", "wholesaler", "b2b_transportation_and_storage_service", "storage_facility", "b2b_industrial_and_machine_service",
    "industrial_facility_or_service"],
  health: ["hospital", "health_care", "outpatient_care_facility", "dental_clinic", "diagnostics_imaging_or_lab_service", "primary_care_or_general_clinic", "medical_service",
    "pediatric_clinic", "emergency_department", "specialized_medical_facility", "specialized_health_care", "emergency_or_urgent_care_facility", "vision_or_eye_care_clinic",
    "reproductive_perinatal_and_womens_care"],
  transit: ["train_station", "airport", "public_transit_facility_or_service", "air_transport_facility_or_service", "pier"],
  worship: ["muslim_place_of_worship", "christian_place_of_worship", "hindu_place_of_worship", "buddhist_place_of_worship", "place_of_worship", "religious_organization"],
  leisure: ["park", "sport_or_fitness_facility", "gym", "stadium_arena", "sport_field", "swimming_pool", "music_venue", "arts_and_entertainment", "event_venue", "community_center"],
} as const;

export type SupplyGroup = keyof typeof SUPPLY_GROUPS;
export type GeneratorGroup = keyof typeof GENERATOR_GROUPS;
export type PoiGroup = SupplyGroup | GeneratorGroup | "other";
export const SUPPLY_KEYS = Object.keys(SUPPLY_GROUPS) as SupplyGroup[];
export const GENERATOR_KEYS = Object.keys(GENERATOR_GROUPS) as GeneratorGroup[];
export const POI_GROUP_KEYS: PoiGroup[] = [...SUPPLY_KEYS, ...GENERATOR_KEYS, "other"];
export const isPoiGroup = (v: unknown): v is PoiGroup => typeof v === "string" && (POI_GROUP_KEYS as string[]).includes(v);

const GROUP_OF = new Map<string, PoiGroup>();
for (const [group, list] of Object.entries({ ...SUPPLY_GROUPS, ...GENERATOR_GROUPS })) for (const c of list) GROUP_OF.set(c, group as PoiGroup);

/** Group of a source category. A place whose category is missing or not listed is "other": counted in the total, in no group. */
export const groupOfCategory = (sourceCategory: string | null | undefined): PoiGroup => GROUP_OF.get((sourceCategory ?? "").trim()) ?? "other";

/**
 * For a business category: which place groups compete directly, which substitute for it, which
 * complement it, and which generators are counted as relevant demand.
 *
 * A category with no `direct` group has no supply evidence in the place data. Its supply axis is
 * then unknown, never zero (business rule 13), and its market quadrant is withheld (BR-041).
 */
export type CategoryRelations = { direct: SupplyGroup[]; substitute: SupplyGroup[]; complementary: PoiGroup[]; generators: GeneratorGroup[] };

const none: CategoryRelations = { direct: [], substitute: [], complementary: [], generators: [] };
export const CATEGORY_RELATIONS: Record<string, CategoryRelations> = {
  food_beverage: { direct: ["fnb"], substitute: ["cstore"], complementary: ["fuel", "cstore"], generators: ["office", "campus", "school", "shopping", "tourism", "transit", "health", "leisure"] },
  convenience_store: { direct: ["cstore"], substitute: ["fnb", "pharmacy"], complementary: ["fuel", "bank"], generators: ["office", "campus", "school", "tourism", "transit", "health", "worship"] },
  auto_care: { direct: ["auto"], substitute: [], complementary: ["fuel", "ev"], generators: ["office", "industry", "shopping", "transit"] },
  financial_service: { direct: ["bank"], substitute: [], complementary: ["cstore", "fuel"], generators: ["office", "shopping", "industry", "campus"] },
  ebt_facility: { direct: ["ev"], substitute: ["fuel"], complementary: ["fnb", "cstore"], generators: ["office", "shopping", "tourism", "transit"] },
  other_service: { direct: ["courier", "pharmacy", "laundry", "beauty"], substitute: [], complementary: ["cstore", "fnb"], generators: ["office", "campus", "school", "health", "shopping"] },
  advertising: none, activation: none, office: none, pertamina_product: none, umkm: none,
};
export const relationsOf = (category: string): CategoryRelations => CATEGORY_RELATIONS[category] ?? none;
export const hasSupplyEvidence = (category: string): boolean => relationsOf(category).direct.length > 0;
