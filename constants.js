export const NEIGHBOURHOODS = [
  'Karen', 'Runda', 'Muthaiga', 'Gigiri', 'Lavington', 'Kileleshwa',
  'Kilimani', 'Westlands', 'Parklands', 'South B', 'South C', "Lang'ata",
];

export const PURPOSES = ['sale', 'rent', 'commercial'];

export const RESIDENTIAL_TYPES = ['Bungalow', 'Apartment unit', 'Apartment block', 'Townhouse', 'Maisonette', 'Villa'];
export const COMMERCIAL_TYPES = ['Commercial block'];

// Website category pages and the property types they contain.
export const CATEGORY_TYPES = {
  bungalows: ['Bungalow'],
  apartments: ['Apartment unit', 'Apartment block'],
  townhouses: ['Townhouse'],
  maisonettes: ['Maisonette'],
  villas: ['Villa'],
};

export const FEATURES = [
  'air_conditioning', 'furnished', 'balcony', 'garden', 'pool', 'gym', 'borehole',
  'backup_generator', 'solar_water_heating', 'fibre', 'gated_community',
  'security_24h', 'cctv', 'parking', 'lift', 'dsq',
];

export const PET_POLICIES = ['not_specified', 'allowed', 'not_allowed', 'negotiable'];

export const STATUSES = [
  'Draft', 'Pending approval', 'Available', 'Under offer',
  'Sold', 'Let', 'Leased', 'Withdrawn', 'Expired',
];

// Statuses visitors to the public website can see.
export const PUBLIC_STATUSES = ['Available', 'Under offer'];

export const OWNER_VERIFICATION = ['Not submitted', 'In review', 'Verified', 'Rejected'];

export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 20;
export const LISTING_LIFETIME_DAYS = 60;