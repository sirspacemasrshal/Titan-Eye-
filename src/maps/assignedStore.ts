import { type PlaceDetail, searchPlaces, searchStoreText } from './provider';
import { cleanName, locationId } from './locationIdentity';

const brand = /^titan\s*eye\s*(?:\+|plus\b)/i;
export const isTitanStore = (name: string) => brand.test(name.trim());
export const areaQuery = (text: string) => cleanName(text).replace(/^titan\b(?:\s*eye\s*(?:\+|plus)?)?/i, '').trim();

export async function searchStores(text: string, token: string) {
  if (!text.trim()) return [];
  const area = areaQuery(text);
  const input = ('Titan Eye+ ' + area).trim();
  const predictions = await searchPlaces(input, token);
  const stores = predictions.filter(p => isTitanStore(p.title));
  if (stores.length || area.length < 3) return stores;
  return (await searchStoreText(input)).filter(p => isTitanStore(p.title));
}

export function registration(id: string, place: PlaceDetail) {
  const component = (...types: string[]) => {
    for (const type of types) {
      const value = place.addressComponents?.find(c => c.types?.includes(type))?.longText;
      if (value?.trim()) return cleanName(value);
    }
  };
  const area = component('sublocality_level_1', 'neighborhood', 'sublocality_level_2', 'sublocality');
  const district = component('administrative_area_level_3', 'administrative_area_level_2');
  const pin = component('postal_code');
  if (!id || id !== place.placeId || !isTitanStore(place.name) || !area || !district ||
      !pin || !/^[1-9]\d{5}$/.test(pin) || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return null;
  return {
    p_id: locationId('google:' + id), p_place_id: id, p_title: place.name.trim(),
    p_area: area, p_district: district, p_pin: pin, p_address: place.address,
    p_lat: place.latitude, p_lng: place.longitude,
  };
}

export function branchLabel(place: PlaceDetail) {
  const fields = registration(place.placeId, place);
  return fields ? `Titan Eye+ ${fields.p_area}, ${fields.p_district} - ${fields.p_pin}` : null;
}
