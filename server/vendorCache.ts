import fs from 'fs';
import path from 'path';
import type { RegionalProfile } from '../src/types/garden.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE = path.join(DATA_DIR, 'vendor-cache.json');

export function normalizeRegionKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9,\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEED_REGIONAL_CACHE: Record<string, RegionalProfile> = {
  'phoenix, az': {
    regionKey: 'phoenix, az',
    regionLabel: 'Phoenix, AZ',
    climateSummary: 'Low-Desert Arid (USDA Zone 9b–10a) · Extreme summer heat, low humidity, 300+ sunny days',
    hardinessZone: 'USDA 9b–10a',
    adaptationGuidance:
      'True moisture-loving tropical plants struggle outdoors in Phoenix; achieve lush tropical or layered looks using heat-resilient architectural species (Bird of Paradise, Foxtail Fern, Bougainvillea, Dwarf Date Palm, Agave attenuata) paired with breathable terracotta, shade cloth, or drip emitters.',
    groundingLinks: [],
    cacheHit: true,
    vendors: [
      {
        id: 'phx-whitfill',
        name: 'Whitfill Nursery — Glendale & Camelback',
        regionKey: 'phoenix, az',
        city: 'Phoenix, AZ',
        climateZone: 'USDA 9b–10a · Sonoran Desert',
        address: '820 N Cooper Rd / 2647 E Southern Ave, Phoenix, AZ',
        neighborhood: 'Central & East Valley',
        specialty: 'Desert-adapted palms, citrus, architectural succulents & shade trees',
        services: ['Local Delivery', 'Planting Service', 'Irrigation Advice', 'Seasonal Care'],
        rating: '4.7',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Whitfill+Nursery+Phoenix+AZ',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Giant Bird of Paradise (Strelitzia nicolai)', category: 'plant', unitPrice: 68, unitLabel: '5-gal nursery pot', lightFit: ['medium', 'outdoor'], climateNote: 'Creates bold tropical palm-leaf silhouette; thrives in Phoenix filtered/full sun.' },
          { name: 'Foxtail Fern (Asparagus densiflorus)', category: 'plant', unitPrice: 24, unitLabel: '2-gal pot', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Heat-tolerant feathery foliage ideal for hanging or border tiers.' },
          { name: 'Agave attenuata (Fox Tail Agave)', category: 'plant', unitPrice: 46, unitLabel: '5-gal pot', lightFit: ['medium', 'outdoor'], climateNote: 'Spineless architectural rosette safe for patios and balconies.' },
          { name: 'Trailing Rosemary & Portulacaria afra', category: 'plant', unitPrice: 18, unitLabel: '1-gal hanging pot', lightFit: ['medium', 'outdoor'], climateNote: 'Drought-hardy trailing cascade for railings and high planters.' },
          { name: 'Cactus & Succulent Fast-Drain Mix', category: 'landscape', unitPrice: 16, unitLabel: '1.5 cu ft bag', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Pumice-rich aeration mix prevents root rot.' },
        ],
      },
      {
        id: 'phx-berridge',
        name: 'Berridge Nurseries',
        regionKey: 'phoenix, az',
        city: 'Phoenix, AZ',
        climateZone: 'USDA 9b–10a · Sonoran Desert',
        address: '4647 E Camelback Rd, Phoenix, AZ 85018',
        neighborhood: 'Arcadia',
        specialty: 'Courtyard botanicals, shade-tolerant indoor/patio foliage & glazed pottery',
        services: ['Custom Potting', 'Maintenance Consultation', 'Local Delivery'],
        rating: '4.8',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Berridge+Nurseries+Phoenix+AZ',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'ZZ Plant (Zamioculcas zamiifolia)', category: 'plant', unitPrice: 34, unitLabel: '10-in nursery pot', lightFit: ['low-light', 'medium'], climateNote: 'Thrives in shaded porches and low-light interior alcoves.' },
          { name: 'Golden Pothos Trailing Basket', category: 'plant', unitPrice: 26, unitLabel: '8-in hanging basket', lightFit: ['low-light', 'medium'], climateNote: 'Lush trailing greenery suited to covered shade balconies.' },
          { name: 'Ribbed Matte Terracotta Cylinder Planter', category: 'pot', unitPrice: 54, unitLabel: '14-in planter w/ saucer', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Breathable clay regulates root temperature in warm climates.' },
          { name: 'Hanging Fiberstone Bowl & Brass Chain', category: 'pot', unitPrice: 38, unitLabel: '10-in hanging vessel', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'UV-stabilized lightweight composite.' },
        ],
      },
      {
        id: 'phx-pioneer',
        name: 'Pioneer Landscaping Centers — Phoenix',
        regionKey: 'phoenix, az',
        city: 'Phoenix, AZ',
        climateZone: 'USDA 9b–10a · Sonoran Desert',
        address: '3220 E Bell Rd, Phoenix, AZ 85032',
        neighborhood: 'North Phoenix',
        specialty: 'Porcelain & stone deck pavers, decomposed granite, river rock & drip mats',
        services: ['Bulk & Bagged Delivery', 'Hardscape Sizing'],
        rating: '4.6',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Pioneer+Landscaping+Centers+Phoenix+AZ',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Interlocking Acacia Slatted Deck Tiles', category: 'landscape', unitPrice: 44, unitLabel: '10-pack (10 sq ft)', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Snap-together patio surface with drainage grid.' },
          { name: 'Desert Gold Decomposed Granite & Weed Mat', category: 'landscape', unitPrice: 28, unitLabel: '50-lb bag + 25 sq ft mat', lightFit: ['medium', 'outdoor'], climateNote: 'Clean permeable groundcover for bare soil beds.' },
          { name: 'Micro-Drip Balcony Timer & Emitter Kit', category: 'landscape', unitPrice: 42, unitLabel: '10-pot kit', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Cuts water evaporation by 60% in dry summers.' },
        ],
      },
    ],
  },
  'austin, tx': {
    regionKey: 'austin, tx',
    regionLabel: 'Austin, TX',
    climateSummary: 'Humid Subtropical / Central Texas Limestone (USDA 8b–9a) · Hot summers, mild winters',
    hardinessZone: 'USDA 8b–9a',
    adaptationGuidance:
      'Central Texas thrives with heat-hardy perennials, Texas native evergreens, Esperanza, Mexican Feather Grass, and frost-protected patio tropicals like Cast Iron Plant and Kimberly Queen Fern.',
    groundingLinks: [],
    cacheHit: true,
    vendors: [
      {
        id: 'atx-barton',
        name: 'Barton Springs Nursery',
        regionKey: 'austin, tx',
        city: 'Austin, TX',
        climateZone: 'USDA 8b–9a · Central Texas',
        address: '3601 Bee Caves Rd, Austin, TX 78746',
        neighborhood: 'Westlake / Zilker',
        specialty: 'Central Texas natives, organic soils, shade perennials & hanging baskets',
        services: ['Plant Consulting', 'Organic Soil Bulk', 'Delivery'],
        rating: '4.8',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Barton+Springs+Nursery+Austin+TX',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Kimberly Queen Fern (Nephrolepis obliterata)', category: 'plant', unitPrice: 28, unitLabel: '3-gal pot', lightFit: ['low-light', 'medium'], climateNote: 'Handles Austin heat far better than Boston fern.' },
          { name: 'Cast Iron Plant (Aspidistra elatior)', category: 'plant', unitPrice: 36, unitLabel: '3-gal pot', lightFit: ['low-light', 'medium'], climateNote: 'Evergreen architectural foliage for deep shade.' },
          { name: 'Pride of Barbados / Dwarf Palmetto', category: 'plant', unitPrice: 48, unitLabel: '5-gal pot', lightFit: ['outdoor'], climateNote: 'Bold Central Texas full-sun structural specimen.' },
          { name: 'Trailing Silver Ponyfoot (Dichondra)', category: 'plant', unitPrice: 16, unitLabel: '1-gal hanging pot', lightFit: ['medium', 'outdoor'], climateNote: 'Cascading silvery foliage resilient in summer sun.' },
        ],
      },
      {
        id: 'atx-greatoutdoors',
        name: 'The Great Outdoors Nursery',
        regionKey: 'austin, tx',
        city: 'Austin, TX',
        climateZone: 'USDA 8b–9a · Central Texas',
        address: '2730 S Congress Ave, Austin, TX 78704',
        neighborhood: 'South Congress',
        specialty: 'Tropical-look patio plants, handmade Talavera & architectural fiberglass pots',
        services: ['Custom Potting', 'Local Delivery', 'Maintenance Plans'],
        rating: '4.7',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=The+Great+Outdoors+Austin+TX',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Monstera Deliciosa (Patio / Covered Porch)', category: 'plant', unitPrice: 45, unitLabel: '10-in pot', lightFit: ['low-light', 'medium'], climateNote: 'Bring indoors or protect below 40F in winter.' },
          { name: 'Hand-Thrown Basalt Stoneware Planter', category: 'pot', unitPrice: 64, unitLabel: '16-in planter', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Frost-resistant glazed ceramic with drainage tray.' },
          { name: 'Woven Seagrass & Liner Hanging Planter', category: 'pot', unitPrice: 32, unitLabel: '10-in basket', lightFit: ['low-light', 'medium'], climateNote: 'Includes waterproof inner sleeve for decks.' },
          { name: 'Organic Compost & Expanded Shale Potting Blend', category: 'landscape', unitPrice: 18, unitLabel: '2 cu ft bag', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Balances moisture retention and drainage.' },
        ],
      },
      {
        id: 'atx-whittlesey',
        name: 'Whittlesey Landscape Supplies',
        regionKey: 'austin, tx',
        city: 'Austin, TX',
        climateZone: 'USDA 8b–9a · Central Texas',
        address: '3219 S IH 35, Austin, TX 78741',
        neighborhood: 'South Austin',
        specialty: 'Limestone pavers, river gravel, coir landscape mats & hardwood mulch',
        services: ['Flatbed & Bagged Delivery', 'Hardscape Takeoff'],
        rating: '4.6',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Whittlesey+Landscape+Supplies+Austin+TX',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Lueders Limestone Stepping Pavers', category: 'landscape', unitPrice: 22, unitLabel: '18x18 in paver', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Cool underfoot in Texas summers.' },
          { name: 'Interlocking Teak Patio Deck Tiles', category: 'landscape', unitPrice: 48, unitLabel: '10-pack (10 sq ft)', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Weather-oiled hardwood tiles for concrete balconies.' },
          { name: 'Coco-Coir Weed Barrier & Drainage Mat', category: 'landscape', unitPrice: 26, unitLabel: '3x15 ft roll', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Biodegradable mat for beds and planter bases.' },
        ],
      },
    ],
  },
  'seattle, wa': {
    regionKey: 'seattle, wa',
    regionLabel: 'Seattle, WA',
    climateSummary: 'Cool Temperate Maritime (USDA Zone 8b–9a) · Mild wet winters, dry pleasant summers',
    hardinessZone: 'USDA 8b–9a',
    adaptationGuidance:
      'Pacific Northwest gardens excel with evergreen ferns, Japanese Maple, Fatsia japonica (tropical look hardy in PNW shade!), bamboo, rosemary, and frost-proof stoneware pots with elevated pot feet for winter drainage.',
    groundingLinks: [],
    cacheHit: true,
    vendors: [
      {
        id: 'sea-swansons',
        name: 'Swansons Nursery',
        regionKey: 'seattle, wa',
        city: 'Seattle, WA',
        climateZone: 'USDA 8b–9a · Pacific Northwest',
        address: '9701 15th Ave NW, Seattle, WA 98117',
        neighborhood: 'Crown Hill / Ballard',
        specialty: 'PNW shade ferns, Japanese maples, hardy tropical-look shrubs & indoor plants',
        services: ['Local Delivery', 'Container Design', 'Seasonal Maintenance Guide'],
        rating: '4.8',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Swansons+Nursery+Seattle+WA',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Japanese Aralia (Fatsia japonica)', category: 'plant', unitPrice: 42, unitLabel: '3-gal pot', lightFit: ['low-light', 'medium'], climateNote: 'Gives lush palmate tropical leaves while staying evergreen in Seattle winters.' },
          { name: 'Western Sword Fern (Polystichum munitum)', category: 'plant', unitPrice: 22, unitLabel: '2-gal pot', lightFit: ['low-light', 'medium'], climateNote: 'Native PNW lush fern, zero winter fuss.' },
          { name: 'Dwarf Japanese Maple (Acer palmatum)', category: 'plant', unitPrice: 95, unitLabel: '5-gal specimen', lightFit: ['medium', 'outdoor'], climateNote: 'Sculptural courtyard anchor tree.' },
          { name: 'English Ivy & Trailing Campanula Basket', category: 'plant', unitPrice: 24, unitLabel: '10-in hanging basket', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Evergreen trailing greenery for covered rails.' },
        ],
      },
      {
        id: 'sea-sky',
        name: 'Sky Nursery',
        regionKey: 'seattle, wa',
        city: 'Seattle, WA',
        climateZone: 'USDA 8b–9a · Pacific Northwest',
        address: '18528 Aurora Ave N, Shoreline, WA 98133',
        neighborhood: 'North Seattle / Shoreline',
        specialty: 'Frost-proof glazed ceramics, evergreens, moss stones & organic potting soil',
        services: ['Delivery', 'Soil & Mulch Loading', 'Plant Clinic'],
        rating: '4.7',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Sky+Nursery+Shoreline+WA',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Frost-Proof Matte Slate Cylinder Pot', category: 'pot', unitPrice: 58, unitLabel: '15-in pot + pot feet', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'High-fired ceramic prevents winter freeze cracking.' },
          { name: 'Slate Stepping Pavers & Pea Gravel Kit', category: 'landscape', unitPrice: 36, unitLabel: '4 pavers + gravel bag', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'High-traction wet-weather courtyard footing.' },
          { name: 'PNW Acid-Loving Planting Mix & Bark Mulch', category: 'landscape', unitPrice: 15, unitLabel: '2 cu ft bag', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Rich fir bark and compost blend.' },
        ],
      },
    ],
  },
  'bengaluru, india': {
    regionKey: 'bengaluru, india',
    regionLabel: 'Bengaluru, India',
    climateSummary: 'Tropical Savanna Highland · Pleasant 18–32°C year-round, ideal for lush balconies & terraces',
    hardinessZone: 'Tropical Highland',
    adaptationGuidance:
      'Bengaluru supports true lush tropical foliage year-round—Areca Palm, Monstera, Philodendron, Heliconia, Boston Fern, and fragrant Jasmine thrive on balconies and terraces with cocopeat-enriched potting mix and drip irrigation.',
    groundingLinks: [],
    cacheHit: true,
    vendors: [
      {
        id: 'blr-lalbagh',
        name: 'Indiranagar & Lalbagh Heritage Nursery Collective',
        regionKey: 'bengaluru, india',
        city: 'Bengaluru, India',
        climateZone: 'Tropical Savanna Highland',
        address: 'Double Road & Lalbagh West Gate, Bengaluru 560004',
        neighborhood: 'Lalbagh / Indiranagar',
        specialty: 'Tropical balcony foliage, hanging ferns, flowering climbers & red-soil mixes',
        services: ['Home Setup', 'Monthly Gardener Care', 'Same-Day Auto Delivery'],
        rating: '4.8',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Lalbagh+Nursery+Bengaluru',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Areca Palm Cluster (Dypsis lutescens)', category: 'plant', unitPrice: 28, unitLabel: '12-in nursery bag', lightFit: ['medium', 'outdoor'], climateNote: 'Classic lush privacy screen for Bengaluru balconies.' },
          { name: 'Boston Fern & Trailing Pothos Hanging Duo', category: 'plant', unitPrice: 22, unitLabel: '2 hanging pots', lightFit: ['low-light', 'medium'], climateNote: 'Dense tropical waterfall cascade for railings and ceilings.' },
          { name: 'Monstera Deliciosa & Philodendron Xanadu', category: 'plant', unitPrice: 32, unitLabel: '10-in pot', lightFit: ['low-light', 'medium'], climateNote: 'Thrives in Bengaluru mild humidity.' },
          { name: 'Terracotta & Glazed Ceramic Planter Set', category: 'pot', unitPrice: 36, unitLabel: '14-in pot w/ plate', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Handcrafted local potter clay.' },
          { name: 'WPC / Teak Interlocking Balcony Deck Tiles', category: 'landscape', unitPrice: 38, unitLabel: '10-pack (10 sq ft)', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Monsoon-ready drainage tiles.' },
          { name: 'Cocopeat, Vermicompost & Neem Cake Mix', category: 'landscape', unitPrice: 12, unitLabel: '20-kg sack', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Lightweight organic balcony potting substrate.' },
        ],
      },
      {
        id: 'blr-urvann',
        name: 'Koramangala Urban Garden & Pottery Studio',
        regionKey: 'bengaluru, india',
        city: 'Bengaluru, India',
        climateZone: 'Tropical Savanna Highland',
        address: '80 Feet Rd, 4th Block Koramangala, Bengaluru 560034',
        neighborhood: 'Koramangala',
        specialty: 'Designer FRP planters, vertical wall mats, pebbles & automated drip kits',
        services: ['Balcony Makeover', 'Annual Maintenance Contract', 'Drip Installation'],
        rating: '4.7',
        websiteOrMapUrl: 'https://www.google.com/maps/search/?api=1&query=Garden+Center+Koramangala+Bengaluru',
        source: 'cached-nursery',
        updatedAt: '2026-12-01T00:00:00Z',
        catalogHighlights: [
          { name: 'Vertical Felt Pocket Wall Mat (6-Pocket)', category: 'pot', unitPrice: 24, unitLabel: '24x36 in panel', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Space-saving living wall for narrow balconies.' },
          { name: 'White River Pebbles & Drainage Geotextile Mat', category: 'landscape', unitPrice: 19, unitLabel: '15-kg + 10 sq ft mat', lightFit: ['low-light', 'medium', 'outdoor'], climateNote: 'Clean perimeter edging.' },
        ],
      },
    ],
  },
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadVendorCache(): Record<string, RegionalProfile> {
  ensureDataDir();
  if (!fs.existsSync(CACHE_FILE)) {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(SEED_REGIONAL_CACHE, null, 2), 'utf-8');
    return { ...SEED_REGIONAL_CACHE };
  }
  try {
    const raw = fs.readFileSync(CACHE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, RegionalProfile>;
    return { ...SEED_REGIONAL_CACHE, ...parsed };
  } catch {
    return { ...SEED_REGIONAL_CACHE };
  }
}

export function findCachedRegion(query: string): RegionalProfile | null {
  const norm = normalizeRegionKey(query);
  if (!norm) return null;
  const cache = loadVendorCache();

  if (cache[norm]) {
    return { ...cache[norm], cacheHit: true };
  }

  // Fuzzy city prefix match (e.g. "Phoenix" -> "phoenix, az")
  const cityToken = norm.split(',')[0].trim();
  for (const [key, profile] of Object.entries(cache)) {
    const keyCity = key.split(',')[0].trim();
    if (keyCity === cityToken || key.includes(norm) || norm.includes(keyCity)) {
      return { ...profile, cacheHit: true };
    }
  }
  return null;
}

export function saveRegionToCache(profile: RegionalProfile): void {
  ensureDataDir();
  const cache = loadVendorCache();
  const key = normalizeRegionKey(profile.regionLabel || profile.regionKey);
  cache[key] = { ...profile, regionKey: key, cacheHit: false };
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
}

export function listCachedRegions(): RegionalProfile[] {
  const cache = loadVendorCache();
  return Object.values(cache);
}
