// features/marketplace/lib/query.ts
// Which city and area Explore opens on. Used by the page (to fetch the first results on the server) and by the
// view (to start its state), so both always agree.
import { openCity } from '@/lib/cities';
import { knownArea } from '@/lib/geo';
import { workplaceByKey } from '@/lib/commute';

export function exploreStart(get: (key: string) => string | null | undefined, home: { city: string; area: string | null }) {
  // Only open cities: a "coming soon" city in the link or on the profile opens Gandhinagar instead.
  const city: string = openCity(get('city') ?? home.city);
  // From the link if it names an area of this city, otherwise their own area when browsing their own city.
  const area: string = knownArea(city, get('area')) ?? (city === home.city ? knownArea(city, home.area) ?? '' : '');
  const mode = get('mode');
  const roomType: '' | 'Private Room' | 'Shared Room' = mode === 'private' ? 'Private Room' : mode === 'shared' ? 'Shared Room' : '';
  // Furnished stays and "near my workplace" can come from a link, e.g. /home?stays=1&work=gift-city&within=20.
  const stays = get('stays') === '1';
  const workplace = workplaceByKey(get('work'))?.key ?? '';
  const within = Number(get('within')) || 30;
  // "Near my workplace" replaces the area ordering, so no area is selected with it.
  return { city, area: workplace ? '' : area, roomType, stays, workplace, within };
}
