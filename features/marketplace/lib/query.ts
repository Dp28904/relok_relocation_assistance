// features/marketplace/lib/query.ts
// Which city and area Explore opens on. Used by the page (to fetch the first results on the server) and by the
// view (to start its state), so both always agree.
import { openCity } from '@/lib/cities';
import { knownArea } from '@/lib/geo';

export function exploreStart(get: (key: string) => string | null | undefined, home: { city: string; area: string | null }) {
  // Only open cities: a "coming soon" city in the link or on the profile opens Gandhinagar instead.
  const city: string = openCity(get('city') ?? home.city);
  // From the link if it names an area of this city, otherwise their own area when browsing their own city.
  const area: string = knownArea(city, get('area')) ?? (city === home.city ? knownArea(city, home.area) ?? '' : '');
  const mode = get('mode');
  const roomType: '' | 'Private Room' | 'Shared Room' = mode === 'private' ? 'Private Room' : mode === 'shared' ? 'Shared Room' : '';
  return { city, area, roomType };
}
