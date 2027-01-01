import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  vector,
} from 'drizzle-orm/pg-core';

export interface PlantCareGuide {
  botanicalName: string;
  plantType: string;
  placementZones: Array<'hanging' | 'railing' | 'floor'>;
  sunlight: string;
  watering: string;
  soilMix: string;
  fertilizer: string;
  pruningAndCare: string;
  pestControl: string;
  indianClimateNotes: string;
  highlights: string[];
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const plantSpecies = pgTable(
  'plant_species',
  {
    speciesId: text('species_id').primaryKey(),
    commonName: text('common_name').notNull(),
    aliases: text('aliases').array(),

    // 1. HARD FILTER COLUMNS (Fast SQL filtering, zero LLM cost)
    lightNeeds: text('light_needs').array(),
    avoidConditions: text('avoid_conditions').array(),
    waterFrequency: text('water_frequency'),
    humidityNeed: text('humidity_need'),
    petSafe: boolean('pet_safe'),
    difficulty: text('difficulty'),
    balconySuitable: boolean('balcony_suitable'),
    recommendedSupplyTags: text('recommended_supply_tags').array(),

    // 2. CLEAN CARE SUMMARY (Passed to LLM + embedded for vector search)
    careGuide: jsonb('care_guide').$type<PlantCareGuide>(),
    searchEmbedding: vector('search_embedding', { dimensions: 768 }),
  },
  (table) => [
    index('idx_plant_species_water_freq').on(table.waterFrequency),
    index('idx_plant_species_difficulty').on(table.difficulty),
    index('idx_plant_species_pet_safe').on(table.petSafe),
    index('idx_plant_species_balcony_suitable').on(table.balconySuitable),
    index('idx_plant_species_light_needs_gin').using('gin', table.lightNeeds),
    index('idx_plant_species_avoid_gin').using('gin', table.avoidConditions),
    index('idx_plant_species_aliases_gin').using('gin', table.aliases),
    index('idx_plant_species_supply_tags_gin').using('gin', table.recommendedSupplyTags),
  ]
);

export const vendorStores = pgTable('vendor_stores', {
  storeId: text('store_id').primaryKey(),
  name: text('name').notNull(),
  domain: text('domain').notNull().unique(),
  websiteUrl: text('website_url').notNull(),
  dataSourceType: text('data_source_type').notNull().default('scraped'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const vendorPlantListings = pgTable(
  'vendor_plant_listings',
  {
    listingId: text('listing_id').primaryKey(),
    vendorSku: text('vendor_sku'),
    vendorStoreId: text('vendor_store_id')
      .notNull()
      .references(() => vendorStores.storeId, { onDelete: 'cascade' }),
    speciesId: text('species_id')
      .notNull()
      .references(() => plantSpecies.speciesId, { onDelete: 'cascade' }),
    productName: text('product_name').notNull(),
    category: text('category').notNull().default('plant'),
    potOrBagSize: text('pot_or_bag_size'),
    price: numeric('price', { precision: 10, scale: 2 }),
    mrp: numeric('mrp', { precision: 10, scale: 2 }),
    currency: text('currency').notNull().default('INR'),
    quantityAvailable: integer('quantity_available').notNull().default(1),
    availabilityStatus: text('availability_status').notNull().default('Unknown'),
    sourceUrl: text('source_url').notNull(),
    imageUrl: text('image_url'),
    dataOrigin: text('data_origin').notNull().default('scraped'),
    extractionMethod: text('extraction_method').notNull().default('sitemap_index'),
    scrapedAt: timestamp('scraped_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_vendor_plant_listings_species_id').on(table.speciesId),
    index('idx_vendor_plant_listings_store_id').on(table.vendorStoreId),
    index('idx_vendor_plant_listings_price').on(table.speciesId, table.price),
    index('idx_vendor_plant_listings_vendor_sku').on(table.vendorStoreId, table.vendorSku),
  ]
);

export const vendorSupplyListings = pgTable(
  'vendor_supply_listings',
  {
    listingId: text('listing_id').primaryKey(),
    vendorSku: text('vendor_sku'),
    vendorStoreId: text('vendor_store_id')
      .notNull()
      .references(() => vendorStores.storeId, { onDelete: 'cascade' }),
    productName: text('product_name').notNull(),
    category: text('category').notNull(),
    supplyTags: text('supply_tags')
      .array()
      .default(sql`'{}'::text[]`),
    potOrBagSize: text('pot_or_bag_size'),
    price: numeric('price', { precision: 10, scale: 2 }),
    mrp: numeric('mrp', { precision: 10, scale: 2 }),
    currency: text('currency').notNull().default('INR'),
    quantityAvailable: integer('quantity_available').notNull().default(1),
    availabilityStatus: text('availability_status').notNull().default('Unknown'),
    sourceUrl: text('source_url').notNull(),
    imageUrl: text('image_url'),
    dataOrigin: text('data_origin').notNull().default('scraped'),
    scrapedAt: timestamp('scraped_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_vendor_supply_listings_store_id').on(table.vendorStoreId),
    index('idx_vendor_supply_listings_category').on(table.category),
    index('idx_vendor_supply_listings_vendor_sku').on(table.vendorStoreId, table.vendorSku),
  ]
);

export const plantPricing = pgTable(
  'plant_pricing',
  {
    speciesId: text('species_id')
      .primaryKey()
      .references(() => plantSpecies.speciesId, { onDelete: 'cascade' }),
    minVendorPrice: numeric('min_vendor_price', { precision: 10, scale: 2 }),
    ownerPrice: numeric('owner_price', { precision: 10, scale: 2 }),
    currency: text('currency').notNull().default('INR'),
    notes: text('notes'),
    updatedBy: text('updated_by'),
    syncedAt: timestamp('synced_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_plant_pricing_owner_price').on(table.ownerPrice),
  ]
);

export const plantSpeciesRelations = relations(plantSpecies, ({ many, one }) => ({
  vendorListings: many(vendorPlantListings),
  pricing: one(plantPricing, {
    fields: [plantSpecies.speciesId],
    references: [plantPricing.speciesId],
  }),
}));

export const plantPricingRelations = relations(plantPricing, ({ one }) => ({
  species: one(plantSpecies, {
    fields: [plantPricing.speciesId],
    references: [plantSpecies.speciesId],
  }),
}));

export const vendorStoresRelations = relations(vendorStores, ({ many }) => ({
  plantListings: many(vendorPlantListings),
  supplyListings: many(vendorSupplyListings),
}));

export const vendorPlantListingsRelations = relations(vendorPlantListings, ({ one }) => ({
  vendorStore: one(vendorStores, {
    fields: [vendorPlantListings.vendorStoreId],
    references: [vendorStores.storeId],
  }),
  species: one(plantSpecies, {
    fields: [vendorPlantListings.speciesId],
    references: [plantSpecies.speciesId],
  }),
}));

export const vendorSupplyListingsRelations = relations(vendorSupplyListings, ({ one }) => ({
  vendorStore: one(vendorStores, {
    fields: [vendorSupplyListings.vendorStoreId],
    references: [vendorStores.storeId],
  }),
}));
